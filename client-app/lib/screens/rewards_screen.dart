import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:intl/intl.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

class RewardsScreen extends StatefulWidget {
  const RewardsScreen({super.key});

  @override
  State<RewardsScreen> createState() => _RewardsScreenState();
}

class _RewardsScreenState extends State<RewardsScreen> {
  final _claimCodeController = TextEditingController();
  Map<String, dynamic>? _profile;
  List<Map<String, dynamic>> _earnings = [];
  List<Map<String, dynamic>> _requests = [];
  List<Map<String, dynamic>> _invites = [];
  List<Map<String, dynamic>> _conversations = [];
  bool _isLoading = true;
  bool _isClaiming = false;
  String? _error;

  SupabaseClient get _client => Supabase.instance.client;
  String get _userId => _client.auth.currentUser!.id;

  @override
  void initState() {
    super.initState();
    unawaited(_loadRewards());
  }

  @override
  void dispose() {
    _claimCodeController.dispose();
    super.dispose();
  }

  Future<void> _loadRewards() async {
    try {
      final results = await Future.wait<dynamic>([
        _client
            .from('client_profiles')
            .select('referral_code,referred_by')
            .eq('user_id', _userId)
            .maybeSingle(),
        _client
            .from('client_referral_earnings')
            .select('amount,created_at,referred_user_id')
            .eq('user_id', _userId)
            .order('created_at', ascending: false),
        _client
            .from('client_referral_requests')
            .select('amount,request_type,payout_phone,conversation_id,status,created_at')
            .eq('user_id', _userId)
            .order('created_at', ascending: false),
        _client
            .from('client_profiles')
            .select('user_id,display_name,created_at')
            .eq('referred_by', _userId)
            .order('created_at', ascending: false),
        _client
            .from('client_conversations')
            .select('id,subject,quoted_amount,quoted_currency,status')
            .eq('client_id', _userId)
            .order('updated_at', ascending: false),
      ]);
      if (mounted) {
        setState(() {
          _profile = results[0] as Map<String, dynamic>?;
          _earnings = List<Map<String, dynamic>>.from(results[1]);
          _requests = List<Map<String, dynamic>>.from(results[2]);
          _invites = List<Map<String, dynamic>>.from(results[3]);
          _conversations = List<Map<String, dynamic>>.from(results[4]);
          _isLoading = false;
          _error = null;
        });
      }
    } catch (error) {
      if (mounted) {
        setState(() {
          _isLoading = false;
          _error =           'Could not load Team Rewards: $error';
        });
      }
    }
  }

  double get _earned =>
      _earnings.fold<double>(
        0,
        (total, row) => total + (row['amount'] as num).toDouble(),
      );

  double get _reserved => _requests
      .where((row) => const ['pending', 'paid', 'applied'].contains(row['status']))
      .fold<double>(
        0,
        (total, row) => total + (row['amount'] as num).toDouble(),
      );

  String _money(num value) => NumberFormat.currency(
        locale: 'en',
        symbol: 'KSh ',
        decimalDigits: 2,
      ).format(value);

  Future<void> _claimReferralCode() async {
    final code = _claimCodeController.text.trim().toUpperCase();
    if (code.isEmpty) return;
    setState(() {
      _isClaiming = true;
      _error = null;
    });
    try {
      final result = await _client.rpc(
        'claim_client_referral',
        params: {'code': code},
      );
      if (result != true) {
        throw Exception('That code could not be applied. Check it and try again.');
      }
      _claimCodeController.clear();
      await _loadRewards();
      if (mounted) _showMessage('Invite code applied.');
    } catch (error) {
      if (mounted) _showMessage('Invite code could not be applied: $error');
    } finally {
      if (mounted) setState(() => _isClaiming = false);
    }
  }

  Future<void> _requestReward() async {
    final amountController = TextEditingController();
    final phoneController = TextEditingController();
    var requestType = 'payout';
    String? conversationId;
    final eligibleOrders = _conversations.where((conversation) =>
        conversation['quoted_amount'] != null &&
        conversation['quoted_currency'] == 'KES' &&
        !const ['completed', 'cancelled'].contains(conversation['status']));

    final result = await showDialog<_RewardRequest>(
      context: context,
      builder: (dialogContext) => StatefulBuilder(
        builder: (context, setDialogState) => AlertDialog(
          title: const Text('Use Team Rewards balance'),
          content: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                TextField(
                  controller: amountController,
                  keyboardType:
                      const TextInputType.numberWithOptions(decimal: true),
                  decoration: InputDecoration(
                    labelText: 'Amount in KSh (available ${_money(_earned - _reserved)})',
                  ),
                ),
                const SizedBox(height: 12),
                DropdownButtonFormField<String>(
                  initialValue: requestType,
                  decoration: const InputDecoration(labelText: 'Request type'),
                  items: const [
                    DropdownMenuItem(
                      value: 'payout',
                      child: Text('M-Pesa payout'),
                    ),
                    DropdownMenuItem(
                      value: 'service_credit',
                      child: Text('Credit a KSh order'),
                    ),
                  ],
                  onChanged: (value) => setDialogState(() {
                    requestType = value ?? 'payout';
                    conversationId = null;
                  }),
                ),
                if (requestType == 'payout') ...[
                  const SizedBox(height: 12),
                  TextField(
                    controller: phoneController,
                    keyboardType: TextInputType.phone,
                    decoration: const InputDecoration(
                      labelText: 'Kenyan M-Pesa number',
                      hintText: '07XXXXXXXX or +2547XXXXXXXX',
                    ),
                  ),
                ] else ...[
                  const SizedBox(height: 12),
                  DropdownButtonFormField<String>(
                    initialValue: conversationId,
                    decoration: const InputDecoration(labelText: 'KSh order'),
                    items: eligibleOrders
                        .map((conversation) => DropdownMenuItem(
                              value: conversation['id'] as String,
                              child: Text(
                                conversation['subject'] as String,
                                overflow: TextOverflow.ellipsis,
                              ),
                            ))
                        .toList(),
                    onChanged: (value) =>
                        setDialogState(() => conversationId = value),
                  ),
                  if (eligibleOrders.isEmpty)
                    const Padding(
                      padding: EdgeInsets.only(top: 8),
                      child: Text('No open KSh-quoted order is eligible.'),
                    ),
                ],
              ],
            ),
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(dialogContext),
              child: const Text('Cancel'),
            ),
            FilledButton(
              onPressed: () {
                final amount = num.tryParse(amountController.text.trim());
                if (amount == null || amount <= 0) {
                  _showMessage('Enter a valid KSh amount.');
                  return;
                }
                if (requestType == 'service_credit' && conversationId == null) {
                  _showMessage('Select an eligible KSh order.');
                  return;
                }
                Navigator.pop(
                  dialogContext,
                  _RewardRequest(
                    amount: amount,
                    type: requestType,
                    phone: phoneController.text.trim(),
                    conversationId: conversationId,
                  ),
                );
              },
              child: const Text('Send request'),
            ),
          ],
        ),
      ),
    );
    amountController.dispose();
    phoneController.dispose();
    if (!mounted) return;
    if (result == null) return;

    try {
      await _client.rpc(
        'request_client_referral_reward',
        params: {
          '_amount': result.amount,
          '_request_type': result.type,
          '_payout_phone': result.type == 'payout' ? result.phone : null,
          '_conversation_id':
              result.type == 'service_credit' ? result.conversationId : null,
        },
      );
      await _loadRewards();
      if (mounted) _showMessage('Team Rewards request submitted for review.');
    } catch (error) {
      if (mounted) _showMessage('Could not submit reward request: $error');
    }
  }

  void _showMessage(String message) {
    ScaffoldMessenger.of(context)
      ..hideCurrentSnackBar()
      ..showSnackBar(SnackBar(content: Text(message)));
  }

  @override
  Widget build(BuildContext context) {
    if (_isLoading) return const Center(child: CircularProgressIndicator());
    if (_error != null && _profile == null) {
      return Center(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Text(_error!),
            TextButton(
              onPressed: _loadRewards,
              child: const Text('Try again'),
            ),
          ],
        ),
      );
    }
    final activeInviteIds = _earnings
        .map((earning) => earning['referred_user_id'] as String)
        .toSet();
    final code = _profile?['referral_code'] as String? ?? '—';
    final available = _earned - _reserved;
    return RefreshIndicator(
      onRefresh: _loadRewards,
      child: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          Card(
            color: Theme.of(context).colorScheme.primaryContainer,
            child: Padding(
              padding: const EdgeInsets.all(18),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text('Available balance',
                      style: Theme.of(context).textTheme.titleMedium),
                  const SizedBox(height: 6),
                  Text(
                    _money(available),
                    style: Theme.of(context).textTheme.headlineMedium,
                  ),
                  const SizedBox(height: 4),
                  const Text(
                    'Earn KSh 500 after a referred customer completes and pays '
                    'for an eligible order.',
                  ),
                  const SizedBox(height: 14),
                  FilledButton.icon(
                    onPressed: available > 0 ? _requestReward : null,
                    icon: const Icon(Icons.payments_outlined),
                    label: const Text('Request payout or order credit'),
                  ),
                ],
              ),
            ),
          ),
          Card(
            child: ListTile(
              title: const Text('Your invite code'),
              subtitle: Text(
                code,
                style: Theme.of(context).textTheme.titleLarge,
              ),
              trailing: IconButton(
                tooltip: 'Copy invite code',
                onPressed: code == '—'
                    ? null
                    : () async {
                        await Clipboard.setData(ClipboardData(text: code));
                        if (mounted) _showMessage('Invite code copied.');
                      },
                icon: const Icon(Icons.copy),
              ),
            ),
          ),
          if (_profile?['referred_by'] == null)
            Card(
              child: Padding(
                padding: const EdgeInsets.all(16),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text('Have an invite code?',
                        style: Theme.of(context).textTheme.titleMedium),
                    const SizedBox(height: 10),
                    TextField(
                      controller: _claimCodeController,
                      textCapitalization: TextCapitalization.characters,
                      decoration: const InputDecoration(
                        labelText: 'Invite code',
                      ),
                    ),
                    const SizedBox(height: 10),
                    OutlinedButton(
                      onPressed: _isClaiming ? null : _claimReferralCode,
                      child: const Text('Apply invite code'),
                    ),
                  ],
                ),
              ),
            ),
          const SizedBox(height: 12),
          Text('People you invited',
              style: Theme.of(context).textTheme.titleLarge),
          if (_invites.isEmpty)
            const Padding(
              padding: EdgeInsets.symmetric(vertical: 12),
              child: Text('Share your invite code to start earning Team Rewards.'),
            ),
          ..._invites.map((invite) {
            final active = activeInviteIds.contains(invite['user_id']);
            return Card(
              child: ListTile(
                leading: Icon(
                  active ? Icons.check_circle_outline : Icons.hourglass_bottom,
                ),
                title: Text(invite['display_name'] as String),
                subtitle: Text(active ? 'Order completed' : 'Not yet qualified'),
                trailing: active ? const Text('KSh 500 earned') : null,
              ),
            );
          }),
          const SizedBox(height: 12),
          Text('Reward request history',
              style: Theme.of(context).textTheme.titleLarge),
          if (_requests.isEmpty)
            const Padding(
              padding: EdgeInsets.symmetric(vertical: 12),
              child: Text('No payout or service-credit requests yet.'),
            ),
          ..._requests.map((request) => Card(
                child: ListTile(
                  leading: const Icon(Icons.receipt_long_outlined),
                  title: Text(
                    '${_money(request['amount'] as num)} · '
                    '${request['request_type'] == 'payout' ? 'M-Pesa payout' : 'Order credit'}',
                  ),
                  subtitle: Text(
                    '${request['status']} · ${DateFormat.yMMMd().format(DateTime.parse(request['created_at'] as String).toLocal())}',
                  ),
                ),
              )),
          const SizedBox(height: 72),
        ],
      ),
    );
  }
}

class _RewardRequest {
  const _RewardRequest({
    required this.amount,
    required this.type,
    required this.phone,
    required this.conversationId,
  });

  final num amount;
  final String type;
  final String phone;
  final String? conversationId;
}
