import 'package:flutter/material.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

import '../app_config.dart';

class AuthScreen extends StatefulWidget {
  const AuthScreen({super.key});

  @override
  State<AuthScreen> createState() => _AuthScreenState();
}

class _AuthScreenState extends State<AuthScreen> {
  final _formKey = GlobalKey<FormState>();
  final _nameController = TextEditingController();
  final _emailController = TextEditingController();
  final _passwordController = TextEditingController();
  final _referralController = TextEditingController();
  bool _isRegistering = false;
  bool _isBusy = false;
  bool _obscurePassword = true;
  String? _notice;
  String? _error;

  SupabaseClient get _client => Supabase.instance.client;

  @override
  void dispose() {
    _nameController.dispose();
    _emailController.dispose();
    _passwordController.dispose();
    _referralController.dispose();
    super.dispose();
  }

  Future<void> _submitEmail() async {
    if (!_formKey.currentState!.validate()) return;
    setState(() {
      _isBusy = true;
      _error = null;
      _notice = null;
    });

    try {
      final email = _emailController.text.trim();
      if (_isRegistering) {
        final referral = _referralController.text.trim().toUpperCase();
        final response = await _client.auth.signUp(
          email: email,
          password: _passwordController.text,
          emailRedirectTo: authRedirectUrl,
          data: {
            'display_name': _nameController.text.trim(),
            if (referral.isNotEmpty) 'referral_code': referral,
          },
        );
        if (response.session == null && mounted) {
          setState(() {
            _notice = 'Check your email to confirm your new account.';
          });
        }

        void _showFeedback(String message, {bool error = false}) {
          if (!mounted) return;
          ScaffoldMessenger.of(context)
            ..hideCurrentSnackBar()
            ..showSnackBar(
              SnackBar(
                behavior: SnackBarBehavior.floating,
                backgroundColor: error
                    ? Theme.of(context).colorScheme.error
                    : Theme.of(context).colorScheme.primary,
                content: Text(message),
              ),
            );
        }
      } else {
        await _client.auth.signInWithPassword(
          email: email,
          password: _passwordController.text,
        );
      }
    } on AuthException catch (error) {
      if (mounted) {
        setState(() => _error = error.message);
        _showFeedback(error.message, error: true);
      }
    } catch (error) {
      if (mounted) {
        setState(() => _error = 'Could not sign in: $error');
        _showFeedback('Could not sign in: $error', error: true);
      }
    } finally {
      if (mounted) setState(() => _isBusy = false);
    }
  }

  Future<void> _signInWithGoogle() async {
    setState(() {
      _isBusy = true;
      _error = null;
      _notice = null;
    });
    try {
      await _client.auth.signInWithOAuth(
        OAuthProvider.google,
        redirectTo: authRedirectUrl,
      );
    } on AuthException catch (error) {
      if (mounted) {
        setState(() => _error = error.message);
        _showFeedback(error.message, error: true);
      }
    } catch (error) {
      if (mounted) {
        setState(() => _error = 'Google sign-in failed: $error');
        _showFeedback('Google sign-in failed: $error', error: true);
      }
    } finally {
      if (mounted) setState(() => _isBusy = false);
    }
  }

  Future<void> _sendPasswordReset() async {
    final email = _emailController.text.trim();
    if (email.isEmpty || !email.contains('@')) {
      setState(() => _error = 'Enter your email address first.');
      return;
    }
    setState(() {
      _isBusy = true;
      _error = null;
      _notice = null;
    });
    try {
      await _client.auth.resetPasswordForEmail(
        email,
        redirectTo: authRedirectUrl,
      );
      if (mounted) {
        setState(() => _notice = 'Password reset instructions were sent.');
        _showFeedback('Password reset instructions were sent.');
      }
    } on AuthException catch (error) {
      if (mounted) {
        setState(() => _error = error.message);
        _showFeedback(error.message, error: true);
      }
    } catch (error) {
      if (mounted) {
        setState(() => _error = 'Could not send reset email: $error');
        _showFeedback('Could not send reset email: $error', error: true);
      }
    } finally {
      if (mounted) setState(() => _isBusy = false);
    }
  }

  String? _required(String? value, String label) {
    if (value == null || value.trim().isEmpty) return '$label is required.';
    return null;
  }

  @override
  Widget build(BuildContext context) => Scaffold(
        body: SafeArea(
          child: Center(
            child: SingleChildScrollView(
              padding: const EdgeInsets.all(24),
              child: ConstrainedBox(
                constraints: const BoxConstraints(maxWidth: 460),
                child: Card(
                  child: Padding(
                    padding: const EdgeInsets.all(24),
                    child: Form(
                      key: _formKey,
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: [
                          TweenAnimationBuilder<double>(
                            duration: const Duration(milliseconds: 900),
                            curve: Curves.easeOutBack,
                            tween: Tween(begin: .3, end: 1),
                            builder: (context, value, child) => Transform.scale(
                              scale: value,
                              child: Opacity(opacity: value.clamp(0, 1), child: child),
                            ),
                            child: const Icon(Icons.workspaces_outline, size: 44),
                          ),
                          const SizedBox(height: 12),
                          Text(
                            "Jomwanje's Pro App",
                            textAlign: TextAlign.center,
                            style: Theme.of(context).textTheme.headlineSmall,
                          ),
                          const SizedBox(height: 6),
                          Text(
                            'Your projects, messages and rewards in one place.',
                            textAlign: TextAlign.center,
                            style: Theme.of(context).textTheme.bodyMedium,
                          ),
                          const SizedBox(height: 24),
                          if (_isRegistering) ...[
                            TextFormField(
                              controller: _nameController,
                              textCapitalization: TextCapitalization.words,
                              decoration:
                                  const InputDecoration(labelText: 'Full name'),
                              validator: (value) {
                                final error = _required(value, 'Name');
                                if (error != null) return error;
                                if (value!.trim().length < 2) {
                                  return 'Enter at least two characters.';
                                }
                                return null;
                              },
                            ),
                            const SizedBox(height: 12),
                          ],
                          TextFormField(
                            controller: _emailController,
                            keyboardType: TextInputType.emailAddress,
                            autofillHints: const [AutofillHints.email],
                            decoration:
                                const InputDecoration(labelText: 'Email'),
                            validator: (value) {
                              final error = _required(value, 'Email');
                              if (error != null) return error;
                              if (!value!.contains('@')) {
                                return 'Enter a valid email address.';
                              }
                              return null;
                            },
                          ),
                          const SizedBox(height: 12),
                          TextFormField(
                            controller: _passwordController,
                            obscureText: _obscurePassword,
                            autofillHints: [
                              _isRegistering
                                  ? AutofillHints.newPassword
                                  : AutofillHints.password,
                            ],
                            decoration: InputDecoration(
                              labelText: 'Password',
                              suffixIcon: IconButton(
                                onPressed: () => setState(
                                  () => _obscurePassword = !_obscurePassword,
                                ),
                                icon: Icon(
                                  _obscurePassword
                                      ? Icons.visibility_outlined
                                      : Icons.visibility_off_outlined,
                                ),
                              ),
                            ),
                            validator: (value) {
                              final error = _required(value, 'Password');
                              if (error != null) return error;
                              if (_isRegistering && value!.length < 8) {
                                return 'Use at least 8 characters.';
                              }
                              return null;
                            },
                          ),
                          if (_isRegistering) ...[
                            const SizedBox(height: 12),
                            TextFormField(
                              controller: _referralController,
                              textCapitalization:
                                  TextCapitalization.characters,
                              decoration: const InputDecoration(
                                labelText: 'Referral code (optional)',
                              ),
                            ),
                          ],
                          if (_error != null) ...[
                            const SizedBox(height: 12),
                            Text(
                              _error!,
                              style: TextStyle(
                                color: Theme.of(context).colorScheme.error,
                              ),
                            ),
                          ],
                          if (_notice != null) ...[
                            const SizedBox(height: 12),
                            Text(
                              _notice!,
                              style: TextStyle(
                                color: Theme.of(context).colorScheme.primary,
                              ),
                            ),
                          ],
                          const SizedBox(height: 18),
                          FilledButton(
                            onPressed: _isBusy ? null : _submitEmail,
                            child: _isBusy
                                ? const SizedBox.square(
                                    dimension: 20,
                                    child: CircularProgressIndicator(
                                      strokeWidth: 2,
                                    ),
                                  )
                                : Text(_isRegistering
                                    ? 'Create account'
                                    : 'Sign in'),
                          ),
                          if (!_isRegistering)
                            TextButton(
                              onPressed: _isBusy ? null : _sendPasswordReset,
                              child: const Text('Forgot password?'),
                            ),
                          OutlinedButton.icon(
                            onPressed: _isBusy ? null : _signInWithGoogle,
                            icon: const Icon(Icons.g_mobiledata, size: 28),
                            label: const Text('Continue with Google'),
                          ),
                          TextButton(
                            onPressed: _isBusy
                                ? null
                                : () => setState(() {
                                      _isRegistering = !_isRegistering;
                                      _error = null;
                                      _notice = null;
                                    }),
                            child: Text(
                              _isRegistering
                                  ? 'Already have an account? Sign in'
                                  : 'New here? Create an account',
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
                ),
              ),
            ),
          ),
        ),
      );
}
