import 'dart:async';

import 'package:flutter/material.dart';
import 'package:intl/intl.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

import 'conversation_screen.dart';

class ProjectsScreen extends StatefulWidget {
  const ProjectsScreen({super.key});

  @override
  State<ProjectsScreen> createState() => _ProjectsScreenState();
}

class _ProjectsScreenState extends State<ProjectsScreen> {
  final _subjectController = TextEditingController();
  List<Map<String, dynamic>> _conversations = [];
  RealtimeChannel? _channel;
  bool _isLoading = true;
  bool _isCreating = false;
  String? _error;

  SupabaseClient get _client => Supabase.instance.client;

  @override
  void initState() {
    super.initState();
    unawaited(_loadConversations());
    final userId = _client.auth.currentUser!.id;
    _channel = _client
        .channel('client-projects-$userId')
        .onPostgresChanges(
          event: PostgresChangeEvent.all,
          schema: 'public',
          table: 'client_conversations',
          filter: PostgresChangeFilter(
            type: PostgresChangeFilterType.eq,
            column: 'client_id',
            value: userId,
          ),
          callback: (_) => unawaited(_loadConversations()),
        )
        .subscribe();
  }

  @override
  void dispose() {
    _subjectController.dispose();
    final channel = _channel;
    if (channel != null) unawaited(_client.removeChannel(channel));
    super.dispose();
  }

  Future<void> _loadConversations() async {
    try {
      final rows = await _client
          .from('client_conversations')
          .select()
          .eq('client_id', _client.auth.currentUser!.id)
          .order('updated_at', ascending: false);
      if (mounted) {
        setState(() {
          _conversations = List<Map<String, dynamic>>.from(rows);
          _isLoading = false;
          _error = null;
        });
      }
    } catch (error) {
      if (mounted) {
        setState(() {
          _isLoading = false;
          _error = 'Could not load projects: $error';
        });
      }
    }
  }

  Future<void> _createConversation([StateSetter? refreshDialog]) async {
    final subject = _subjectController.text.trim();
    if (subject.length < 3) {
      setState(() => _error = 'Enter a project topic of at least 3 characters.');
      refreshDialog?.call(() {});
      return;
    }
    setState(() {
      _isCreating = true;
      _error = null;
    });
    refreshDialog?.call(() {});
    var dialogClosed = false;
    try {
      await _client.from('client_conversations').insert({
        'client_id': _client.auth.currentUser!.id,
        'subject': subject,
      });
      _subjectController.clear();
      if (mounted) {
        Navigator.of(context).pop();
        dialogClosed = true;
      }
      await _loadConversations();
    } catch (error) {
      if (mounted) {
        setState(() => _error = 'Could not start a conversation: $error');
      }
      if (!dialogClosed) refreshDialog?.call(() {});
    } finally {
      if (mounted) {
        setState(() => _isCreating = false);
        if (!dialogClosed) refreshDialog?.call(() {});
      }
    }
  }

  Future<void> _showNewProjectDialog() async {
    setState(() => _error = null);
    await showDialog<void>(
      context: context,
      barrierDismissible: false,
      builder: (dialogContext) => StatefulBuilder(
        builder: (context, setDialogState) => AlertDialog(
          title: const Text('Start a conversation'),
          content: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              TextField(
                controller: _subjectController,
                maxLength: 120,
                textCapitalization: TextCapitalization.sentences,
                decoration: const InputDecoration(
                  labelText: 'What would you like help with?',
                  hintText: 'Website, online shop, automation, music...',
                ),
                onSubmitted: (_) => _createConversation(setDialogState),
              ),
              if (_error != null)
                Padding(
                  padding: const EdgeInsets.only(top: 8),
                  child: Text(
                    _error!,
                    style: TextStyle(color: Theme.of(context).colorScheme.error),
                  ),
                ),
            ],
          ),
          actions: [
            TextButton(
              onPressed: _isCreating ? null : () => Navigator.pop(dialogContext),
              child: const Text('Cancel'),
            ),
            FilledButton(
              onPressed: _isCreating
                  ? null
                  : () => _createConversation(setDialogState),
              child: _isCreating
                  ? const SizedBox.square(
                      dimension: 18,
                      child: CircularProgressIndicator(strokeWidth: 2),
                    )
                  : const Text('Start'),
            ),
          ],
        ),
      ),
    );
  }

  String _statusLabel(String? value) => switch (value) {
        'quoted' => 'Quote ready',
        'in_progress' => 'In progress',
        'completed' => 'Completed',
        'cancelled' => 'Closed',
        _ => 'New',
      };

  @override
  Widget build(BuildContext context) => Scaffold(
        floatingActionButton: FloatingActionButton.extended(
          onPressed: _showNewProjectDialog,
          icon: const Icon(Icons.add_comment_outlined),
          label: const Text('New conversation'),
        ),
        body: RefreshIndicator(
          onRefresh: _loadConversations,
          child: _isLoading
              ? const Center(child: CircularProgressIndicator())
              : _error != null && _conversations.isEmpty
                  ? ListView(
                      children: [
                        const SizedBox(height: 100),
                        Center(child: Text(_error!)),
                        Center(
                          child: TextButton(
                            onPressed: _loadConversations,
                            child: const Text('Try again'),
                          ),
                        ),
                      ],
                    )
                  : _conversations.isEmpty
                      ? ListView(
                          padding: const EdgeInsets.all(24),
                          children: const [
                            SizedBox(height: 80),
                            Icon(Icons.forum_outlined, size: 48),
                            SizedBox(height: 12),
                            Text(
                              'Your project conversations will appear here.',
                              textAlign: TextAlign.center,
                            ),
                            SizedBox(height: 64),
                          ],
                        )
                      : ListView.separated(
                          padding: const EdgeInsets.fromLTRB(16, 16, 16, 96),
                          itemCount: _conversations.length,
                          separatorBuilder: (_, __) =>
                              const SizedBox(height: 8),
                          itemBuilder: (context, index) {
                            final conversation = _conversations[index];
                            final quote = conversation['quoted_amount'];
                            final currency = conversation['quoted_currency'];
                            return Card(
                              child: ListTile(
                                leading: const CircleAvatar(
                                  child: Icon(Icons.chat_bubble_outline),
                                ),
                                title: Text(conversation['subject'] as String),
                                subtitle: Text(
                                  '${_statusLabel(conversation['status'] as String?)}'
                                  '${quote == null ? '' : ' · $currency $quote'}'
                                  '\nUpdated ${DateFormat.yMMMd().format(DateTime.parse(conversation['updated_at'] as String).toLocal())}',
                                ),
                                isThreeLine: true,
                                trailing: const Icon(Icons.chevron_right),
                                onTap: () async {
                                  await Navigator.of(context).push(
                                    MaterialPageRoute<void>(
                                      builder: (_) => ConversationScreen(
                                        conversation: conversation,
                                      ),
                                    ),
                                  );
                                  if (mounted) unawaited(_loadConversations());
                                },
                              ),
                            );
                          },
                        ),
        ),
      );
}
