import 'dart:async';

import 'package:file_picker/file_picker.dart';
import 'package:flutter/material.dart';
import 'package:intl/intl.dart';
import 'package:mime/mime.dart';
import 'package:supabase_flutter/supabase_flutter.dart';
import 'package:url_launcher/url_launcher.dart';
import 'package:uuid/uuid.dart';

class ConversationScreen extends StatefulWidget {
  const ConversationScreen({required this.conversation, super.key});

  final Map<String, dynamic> conversation;

  @override
  State<ConversationScreen> createState() => _ConversationScreenState();
}

class _ConversationScreenState extends State<ConversationScreen> {
  static const _maxAttachmentBytes = 25 * 1024 * 1024;
  final _messageController = TextEditingController();
  final _amountController = TextEditingController();
  final _referenceController = TextEditingController();
  final _uuid = const Uuid();
  List<Map<String, dynamic>> _messages = [];
  List<Map<String, dynamic>> _payments = [];
  PlatformFile? _pendingAttachment;
  PlatformFile? _paymentReceipt;
  String _currency = 'KES';
  String _method = 'mpesa_paybill';
  RealtimeChannel? _channel;
  bool _isLoading = true;
  bool _isSending = false;
  bool _isSubmittingPayment = false;
  String? _error;

  SupabaseClient get _client => Supabase.instance.client;
  String get _conversationId => widget.conversation['id'] as String;
  String get _userId => _client.auth.currentUser!.id;

  @override
  void initState() {
    super.initState();
    _currency = (widget.conversation['quoted_currency'] as String?) ?? 'KES';
    unawaited(_loadConversationData());
    _channel = _client
        .channel('client-conversation-$_conversationId')
        .onPostgresChanges(
          event: PostgresChangeEvent.all,
          schema: 'public',
          table: 'client_messages',
          filter: PostgresChangeFilter(
            type: PostgresChangeFilterType.eq,
            column: 'conversation_id',
            value: _conversationId,
          ),
          callback: (_) => unawaited(_loadConversationData()),
        )
        .onPostgresChanges(
          event: PostgresChangeEvent.all,
          schema: 'public',
          table: 'client_payments',
          filter: PostgresChangeFilter(
            type: PostgresChangeFilterType.eq,
            column: 'conversation_id',
            value: _conversationId,
          ),
          callback: (_) => unawaited(_loadConversationData()),
        )
        .subscribe();
  }

  @override
  void dispose() {
    _messageController.dispose();
    _amountController.dispose();
    _referenceController.dispose();
    final channel = _channel;
    if (channel != null) unawaited(_client.removeChannel(channel));
    super.dispose();
  }

  Future<void> _loadConversationData() async {
    try {
      final results = await Future.wait<dynamic>([
        _client
            .from('client_messages')
            .select()
            .eq('conversation_id', _conversationId)
            .order('created_at'),
        _client
            .from('client_payments')
            .select()
            .eq('conversation_id', _conversationId)
            .order('submitted_at', ascending: false),
      ]);
      if (mounted) {
        setState(() {
          _messages = List<Map<String, dynamic>>.from(results[0]);
          _payments = List<Map<String, dynamic>>.from(results[1]);
          _isLoading = false;
          _error = null;
        });
      }
    } catch (error) {
      if (mounted) {
        setState(() {
          _isLoading = false;
          _error = 'Could not load conversation: $error';
        });
      }
    }
  }

  Future<void> _chooseAttachment({bool forReceipt = false}) async {
    try {
      final files = await FilePicker.pickFiles(type: FileType.any);
      if (files.isEmpty) return;
      final file = files.first;
      final size = await file.length();
      if (size == null || size < 1 || size > _maxAttachmentBytes) {
        if (mounted) _showMessage('Choose a file smaller than 25 MB.');
        return;
      }
      if (mounted) {
        setState(() {
          if (forReceipt) {
            _paymentReceipt = file;
          } else {
            _pendingAttachment = file;
          }
        });
      }
    } catch (error) {
      if (mounted) _showMessage('Could not select the file: $error');
    }
  }

  String _safeFileName(String fileName) {
    final cleaned = fileName
        .replaceAll(RegExp(r'[^A-Za-z0-9._-]+'), '_')
        .replaceAll(RegExp(r'^\.+'), '');
    if (cleaned.isEmpty) return 'attachment';
    final end = cleaned.length > 180 ? 180 : cleaned.length;
    return cleaned.substring(0, end);
  }

  Future<String> _uploadFile(PlatformFile file, {required String folder}) async {
    final name = '${_uuid.v4()}_${_safeFileName(file.name)}';
    final path = '$_userId/$_conversationId/$folder$name';
    final bytes = await file.readAsBytes();
    await _client.storage.from('client-files').uploadBinary(
          path,
          bytes,
          fileOptions: FileOptions(
            contentType: lookupMimeType(file.name) ?? 'application/octet-stream',
            upsert: false,
          ),
        );
    return path;
  }

  Future<void> _sendMessage() async {
    final body = _messageController.text.trim();
    final attachment = _pendingAttachment;
    if (body.isEmpty && attachment == null) return;
    setState(() {
      _isSending = true;
      _error = null;
    });
    try {
      String? path;
      int? attachmentSize;
      if (attachment != null) {
        attachmentSize = await attachment.length();
        if (attachmentSize == null ||
            attachmentSize < 1 ||
            attachmentSize > _maxAttachmentBytes) {
          throw Exception('Choose a file smaller than 25 MB.');
        }
        path = await _uploadFile(attachment, folder: '');
      }
      await _client.from('client_messages').insert({
        'conversation_id': _conversationId,
        'sender_id': _userId,
        'body': body,
        if (attachment != null && path != null) ...{
          'attachment_path': path,
          'file_name': attachment.name,
          'file_size': attachmentSize,
          'content_type':
              lookupMimeType(attachment.name) ?? 'application/octet-stream',
        },
      });
      if (!mounted) return;
      _messageController.clear();
      setState(() => _pendingAttachment = null);
      await _loadConversationData();
    } catch (error) {
      if (mounted) _showMessage('Message could not be sent: $error');
    } finally {
      if (mounted) setState(() => _isSending = false);
    }
  }

  Future<void> _openPrivateFile(String path) async {
    try {
      final url = await _client.storage
          .from('client-files')
          .createSignedUrl(path, 60 * 15);
      final opened = await launchUrl(
        Uri.parse(url),
        mode: LaunchMode.externalApplication,
      );
      if (!opened && mounted) _showMessage('No app could open this file.');
    } catch (error) {
      if (mounted) _showMessage('Could not open private file: $error');
    }
  }

  Future<void> _submitPayment([StateSetter? refreshDialog]) async {
    if (_amountController.text.trim().isEmpty ||
        _referenceController.text.trim().isEmpty) {
      _showMessage('Enter the amount and transaction reference.');
      return;
    }
    final amount = num.tryParse(_amountController.text.trim());
    if (amount == null || amount <= 0) {
      _showMessage('Enter a valid payment amount.');
      return;
    }
    setState(() {
      _isSubmittingPayment = true;
      _error = null;
    });
    refreshDialog?.call(() {});
    var dialogClosed = false;
    try {
      String? receiptPath;
      int? receiptSize;
      final receipt = _paymentReceipt;
      if (receipt != null) {
        receiptSize = await receipt.length();
        if (receiptSize == null ||
            receiptSize < 1 ||
            receiptSize > _maxAttachmentBytes) {
          throw Exception('Choose a receipt smaller than 25 MB.');
        }
        receiptPath = await _uploadFile(receipt, folder: 'payments/');
      }
      await _client.from('client_payments').insert({
        'conversation_id': _conversationId,
        'client_id': _userId,
        'amount': amount,
        'currency': _currency,
        'method': _method,
        'transaction_reference': _referenceController.text.trim(),
        if (receipt != null) ...{
          'receipt_path': receiptPath,
          'receipt_file_name': receipt.name,
          'receipt_file_size': receiptSize,
          'receipt_content_type':
              lookupMimeType(receipt.name) ?? 'application/octet-stream',
        },
      });
      if (!mounted) return;
      _amountController.clear();
      _referenceController.clear();
      setState(() => _paymentReceipt = null);
      if (mounted) Navigator.of(context).pop();
      dialogClosed = true;
      await _loadConversationData();
      if (mounted) {
        _showMessage('Payment details submitted for manual verification.');
      }
    } catch (error) {
      if (mounted) _showMessage('Payment could not be submitted: $error');
    } finally {
      if (mounted) {
        setState(() => _isSubmittingPayment = false);
        if (!dialogClosed) refreshDialog?.call(() {});
      }
    }
  }

  Future<void> _showPaymentDialog() async {
    if (widget.conversation['quoted_amount'] == null) {
      _showMessage('A quote must be added before you can submit a payment.');
      return;
    }
    _currency =
        (widget.conversation['quoted_currency'] as String?)?.toUpperCase() ??
            'KES';
    _method = _currency == 'KES' ? 'mpesa_paybill' : 'bank_transfer';
    _paymentReceipt = null;
    await showDialog<void>(
      context: context,
      builder: (dialogContext) => StatefulBuilder(
        builder: (context, setDialogState) => AlertDialog(
          title: const Text('Submit payment details'),
          content: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                Text(
                  'Quote: $_currency ${widget.conversation['quoted_amount']}'
                  '\nM-Pesa or bank transfers are checked manually.',
                ),
                const SizedBox(height: 16),
                TextField(
                  controller: _amountController,
                  keyboardType:
                      const TextInputType.numberWithOptions(decimal: true),
                  decoration: InputDecoration(labelText: 'Amount ($_currency)'),
                ),
                const SizedBox(height: 12),
                DropdownButtonFormField<String>(
                  initialValue: _method,
                  decoration: const InputDecoration(labelText: 'Payment method'),
                  items: [
                    if (_currency == 'KES')
                      const DropdownMenuItem(
                        value: 'mpesa_paybill',
                        child: Text('M-Pesa Paybill'),
                      ),
                    if (_currency == 'KES')
                      const DropdownMenuItem(
                        value: 'mpesa_phone',
                        child: Text('M-Pesa phone'),
                      ),
                    const DropdownMenuItem(
                      value: 'bank_transfer',
                      child: Text('Bank transfer'),
                    ),
                  ],
                  onChanged: (value) => setDialogState(
                    () => _method = value ?? _method,
                  ),
                ),
                const SizedBox(height: 8),
                Align(
                  alignment: Alignment.centerLeft,
                  child: Text(
                    switch (_method) {
                      'mpesa_paybill' =>
                        'Paybill: 542542 · Account: 40678',
                      'mpesa_phone' => 'M-Pesa phone: 0717 065073',
                      _ =>
                        'I&M Bank · Joseph Mwaura Njenga · Account 059073338946150 · Mwea Branch. Contact the team for international transfer routing details.',
                    },
                    style: Theme.of(context).textTheme.bodySmall,
                  ),
                ),
                const SizedBox(height: 12),
                TextField(
                  controller: _referenceController,
                  maxLength: 3000,
                  decoration: const InputDecoration(
                    labelText: 'Transaction reference',
                    hintText: 'Enter the full M-Pesa/bank confirmation',
                  ),
                ),
                Align(
                  alignment: Alignment.centerLeft,
                  child: TextButton.icon(
                    onPressed: _isSubmittingPayment
                        ? null
                        : () async {
                            await _chooseAttachment(forReceipt: true);
                            setDialogState(() {});
                          },
                    icon: const Icon(Icons.attach_file),
                    label: Text(_paymentReceipt?.name ?? 'Attach receipt'),
                  ),
                ),
                const Align(
                  alignment: Alignment.centerLeft,
                  child: Text('Receipt file limit: 25 MB.'),
                ),
              ],
            ),
          ),
          actions: [
            TextButton(
              onPressed: _isSubmittingPayment
                  ? null
                  : () => Navigator.pop(dialogContext),
              child: const Text('Cancel'),
            ),
            FilledButton(
              onPressed: _isSubmittingPayment
                  ? null
                  : () => _submitPayment(setDialogState),
              child: _isSubmittingPayment
                  ? const SizedBox.square(
                      dimension: 18,
                      child: CircularProgressIndicator(strokeWidth: 2),
                    )
                  : const Text('Submit for review'),
            ),
          ],
        ),
      ),
    );
  }

  void _showMessage(String message) {
    ScaffoldMessenger.of(context)
      ..hideCurrentSnackBar()
      ..showSnackBar(SnackBar(content: Text(message)));
  }

  String _paymentStatus(String status) => switch (status) {
        'verified' => 'Verified',
        'rejected' => 'Needs attention',
        _ => 'Awaiting review',
      };

  Widget _buildChat() {
    if (_isLoading) return const Center(child: CircularProgressIndicator());
    if (_error != null && _messages.isEmpty) {
      return Center(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Text(_error!),
            TextButton(
              onPressed: _loadConversationData,
              child: const Text('Try again'),
            ),
          ],
        ),
      );
    }
    return Column(
      children: [
        Expanded(
          child: _messages.isEmpty
              ? const Center(
                  child: Text('Send a message to start the conversation.'),
                )
              : ListView.builder(
                  padding: const EdgeInsets.all(14),
                  itemCount: _messages.length,
                  itemBuilder: (context, index) {
                    final message = _messages[index];
                    final isMine = message['sender_id'] == _userId;
                    final path = message['attachment_path'] as String?;
                    return Align(
                      alignment: isMine
                          ? Alignment.centerRight
                          : Alignment.centerLeft,
                      child: ConstrainedBox(
                        constraints: BoxConstraints(
                          maxWidth: MediaQuery.sizeOf(context).width * .82,
                        ),
                        child: Card(
                          color: isMine
                              ? Theme.of(context).colorScheme.primaryContainer
                              : null,
                          child: Padding(
                            padding: const EdgeInsets.all(12),
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                if ((message['body'] as String).isNotEmpty)
                                  Text(message['body'] as String),
                                if (path != null)
                                  TextButton.icon(
                                    onPressed: () => _openPrivateFile(path),
                                    icon: const Icon(Icons.attach_file),
                                    label: Text(
                                      message['file_name'] as String? ??
                                          'Open attachment',
                                      overflow: TextOverflow.ellipsis,
                                    ),
                                  ),
                                Text(
                                  DateFormat('MMM d, h:mm a').format(
                                    DateTime.parse(
                                      message['created_at'] as String,
                                    ).toLocal(),
                                  ),
                                  style: Theme.of(context).textTheme.labelSmall,
                                ),
                              ],
                            ),
                          ),
                        ),
                      ),
                    );
                  },
                ),
        ),
        if (_pendingAttachment != null)
          ListTile(
            dense: true,
            leading: const Icon(Icons.attach_file),
            title: Text(
              _pendingAttachment!.name,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
            ),
            trailing: IconButton(
              onPressed: () => setState(() => _pendingAttachment = null),
              icon: const Icon(Icons.close),
            ),
          ),
        SafeArea(
          top: false,
          child: Padding(
            padding: const EdgeInsets.fromLTRB(10, 4, 10, 8),
            child: Row(
              children: [
                IconButton(
                  tooltip: 'Attach a file',
                  onPressed: _isSending ? null : _chooseAttachment,
                  icon: const Icon(Icons.attach_file),
                ),
                Expanded(
                  child: TextField(
                    controller: _messageController,
                    minLines: 1,
                    maxLines: 5,
                    maxLength: 6000,
                    decoration: const InputDecoration(
                      hintText: 'Write a message',
                      counterText: '',
                      isDense: true,
                    ),
                  ),
                ),
                IconButton.filled(
                  tooltip: 'Send message',
                  onPressed: _isSending ? null : _sendMessage,
                  icon: _isSending
                      ? const SizedBox.square(
                          dimension: 18,
                          child: CircularProgressIndicator(strokeWidth: 2),
                        )
                      : const Icon(Icons.send),
                ),
              ],
            ),
          ),
        ),
      ],
    );
  }

  Widget _buildPayments() {
    final quote = widget.conversation['quoted_amount'];
    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        Card(
          child: ListTile(
            leading: const Icon(Icons.request_quote_outlined),
            title: const Text('Project quote'),
            subtitle: Text(
              quote == null
                  ? 'The team has not added a quote yet.'
                  : '${widget.conversation['quoted_currency']} $quote',
            ),
          ),
        ),
        if (quote != null) ...[
          const SizedBox(height: 8),
          FilledButton.icon(
            onPressed: _showPaymentDialog,
            icon: const Icon(Icons.payments_outlined),
            label: const Text('Submit payment details'),
          ),
          const Padding(
            padding: EdgeInsets.symmetric(vertical: 8),
            child: Text(
              'Payment evidence is reviewed by the team. This app does not '
              'confirm receipt of funds automatically.',
            ),
          ),
        ],
        const SizedBox(height: 12),
        Text('Payment history', style: Theme.of(context).textTheme.titleLarge),
        if (_payments.isEmpty)
          const Padding(
            padding: EdgeInsets.only(top: 12),
            child: Text('No payment submissions yet.'),
          ),
        ..._payments.map((payment) {
          final receipt = payment['receipt_path'] as String?;
          return Card(
            child: ListTile(
              leading: const Icon(Icons.receipt_long_outlined),
              title: Text(
                '${payment['currency']} ${payment['amount']} · '
                '${_paymentStatus(payment['status'] as String)}',
              ),
              subtitle: Text(
                '${payment['method']} · ${payment['transaction_reference']}',
              ),
              isThreeLine: true,
              trailing: receipt == null
                  ? null
                  : IconButton(
                      tooltip: 'Open receipt',
                      onPressed: () => _openPrivateFile(receipt),
                      icon: const Icon(Icons.open_in_new),
                    ),
            ),
          );
        }),
      ],
    );
  }

  @override
  Widget build(BuildContext context) => DefaultTabController(
        length: 2,
        child: Scaffold(
          appBar: AppBar(
            title: Text(
              widget.conversation['subject'] as String,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
            ),
            bottom: const TabBar(
              tabs: [
                Tab(icon: Icon(Icons.chat_outlined), text: 'Messages'),
                Tab(icon: Icon(Icons.payments_outlined), text: 'Quote & payments'),
              ],
            ),
          ),
          body: TabBarView(
            children: [
              _buildChat(),
              _isLoading
                  ? const Center(child: CircularProgressIndicator())
                  : _buildPayments(),
            ],
          ),
        ),
      );
}
