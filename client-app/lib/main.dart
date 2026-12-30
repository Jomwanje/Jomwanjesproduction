import 'dart:async';

import 'package:flutter/material.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

import 'app_config.dart';
import 'screens/auth_screen.dart';
import 'screens/password_update_screen.dart';
import 'screens/portal_screen.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  const supabaseUrl = String.fromEnvironment('SUPABASE_URL');
  const supabaseKey = String.fromEnvironment('SUPABASE_ANON_KEY');

  if (supabaseUrl.isEmpty || supabaseKey.isEmpty) {
    runApp(const MissingConfigurationApp());
    return;
  }

  await Supabase.initialize(url: supabaseUrl, anonKey: supabaseKey);
  runApp(const JomwanjeClientApp());
}

class JomwanjeClientApp extends StatelessWidget {
  const JomwanjeClientApp({super.key});

  @override
  Widget build(BuildContext context) => MaterialApp(
        title: "Jomwanje's Pro App",
        debugShowCheckedModeBanner: false,
        theme: ThemeData(
          colorScheme: ColorScheme.fromSeed(
            seedColor: const Color(0xff174f4a),
            brightness: Brightness.light,
          ),
          useMaterial3: true,
          inputDecorationTheme: const InputDecorationTheme(
            border: OutlineInputBorder(),
          ),
        ),
        home: const AuthGate(),
      );
}

class AuthGate extends StatefulWidget {
  const AuthGate({super.key});

  @override
  State<AuthGate> createState() => _AuthGateState();
}

class _AuthGateState extends State<AuthGate> {
  late final StreamSubscription<AuthState> _authSubscription;
  bool _isPasswordRecovery = false;

  @override
  void initState() {
    super.initState();
    _authSubscription =
        Supabase.instance.client.auth.onAuthStateChange.listen((authState) {
      if (!mounted) return;
      setState(() {
        if (authState.event == AuthChangeEvent.passwordRecovery) {
          _isPasswordRecovery = true;
        } else if (authState.event == AuthChangeEvent.signedOut) {
          _isPasswordRecovery = false;
        }
      });
    });
  }

  @override
  void dispose() {
    unawaited(_authSubscription.cancel());
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    if (_isPasswordRecovery) {
      return PasswordUpdateScreen(
        onComplete: () => Supabase.instance.client.auth.signOut(),
      );
    }
    final session = Supabase.instance.client.auth.currentSession;
    return session == null ? const AuthScreen() : const PortalScreen();
  }
}

class MissingConfigurationApp extends StatelessWidget {
  const MissingConfigurationApp({super.key});

  @override
  Widget build(BuildContext context) => MaterialApp(
        home: Scaffold(
          body: Center(
            child: Padding(
              padding: const EdgeInsets.all(24),
              child: Text(
                'App configuration is missing. Build with SUPABASE_URL and '
                'SUPABASE_ANON_KEY dart-defines; see client-app/README.md.',
                textAlign: TextAlign.center,
                style: Theme.of(context).textTheme.titleMedium,
              ),
            ),
          ),
        ),
      );
}
