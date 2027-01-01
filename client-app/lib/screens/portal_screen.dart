import 'package:flutter/material.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

import 'projects_screen.dart';
import 'rewards_screen.dart';

class PortalScreen extends StatefulWidget {
  const PortalScreen({super.key});

  @override
  State<PortalScreen> createState() => _PortalScreenState();
}

class _PortalScreenState extends State<PortalScreen> {
  int _index = 0;

  Future<void> _signOut() async {
    try {
      await Supabase.instance.client.auth.signOut();
    } on AuthException catch (error) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('Could not sign out: ${error.message}')),
        );
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final user = Supabase.instance.client.auth.currentUser;
    final pages = [
      const ProjectsScreen(),
      const RewardsScreen(),
      _ProfilePage(email: user?.email ?? 'Signed in'),
    ];
    return Scaffold(
      appBar: AppBar(
        title: Text(
          ['My projects', 'Referral rewards', 'Account'][_index],
        ),
        actions: [
          IconButton(
            tooltip: 'Sign out',
            onPressed: _signOut,
            icon: const Icon(Icons.logout),
          ),
        ],
      ),
      body: IndexedStack(index: _index, children: pages),
      bottomNavigationBar: NavigationBar(
        selectedIndex: _index,
        onDestinationSelected: (index) => setState(() => _index = index),
        destinations: const [
          NavigationDestination(
            icon: Icon(Icons.forum_outlined),
            selectedIcon: Icon(Icons.forum),
            label: 'Projects',
          ),
          NavigationDestination(
            icon: Icon(Icons.card_giftcard_outlined),
            selectedIcon: Icon(Icons.card_giftcard),
            label: 'Rewards',
          ),
          NavigationDestination(
            icon: Icon(Icons.person_outline),
            selectedIcon: Icon(Icons.person),
            label: 'Account',
          ),
        ],
      ),
    );
  }
}

class _ProfilePage extends StatelessWidget {
  const _ProfilePage({required this.email});

  final String email;

  Future<void> _signOut(BuildContext context) async {
    try {
      await Supabase.instance.client.auth.signOut();
    } on AuthException catch (error) {
      if (context.mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('Could not sign out: ${error.message}')),
        );
      }
    }
  }

  @override
  Widget build(BuildContext context) => ListView(
        padding: const EdgeInsets.all(20),
        children: [
          const CircleAvatar(
            radius: 34,
            child: Icon(Icons.person, size: 36),
          ),
          const SizedBox(height: 16),
          Text(email, textAlign: TextAlign.center),
          const SizedBox(height: 24),
          const Card(
            child: ListTile(
              leading: Icon(Icons.lock_outline),
              title: Text('Private client workspace'),
              subtitle: Text(
                'Your conversations and uploads are visible only to you and '
                'the Jomwanje team.',
              ),
            ),
          ),
          const Card(
            child: ListTile(
              leading: Icon(Icons.support_agent),
              title: Text('Need help?'),
              subtitle: Text(
                'Start a project conversation and the team will reply here.',
              ),
            ),
          ),
          const SizedBox(height: 12),
          const Text(
            'Account settings',
            style: TextStyle(fontWeight: FontWeight.w700),
          ),
          const SizedBox(height: 8),
          Card(
            child: ListTile(
              leading: const Icon(Icons.logout),
              title: const Text('Sign out'),
              subtitle: const Text('Return to the sign-in screen'),
              trailing: const Icon(Icons.chevron_right),
              onTap: () => _signOut(context),
            ),
          ),
        ],
      );
}
