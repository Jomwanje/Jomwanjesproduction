import 'package:flutter_test/flutter_test.dart';
import 'package:jomwanje_client_app/main.dart';

void main() {
  testWidgets('shows setup guidance when Supabase defines are missing',
      (tester) async {
    await tester.pumpWidget(const MissingConfigurationApp());

    expect(find.textContaining('SUPABASE_URL'), findsOneWidget);
    expect(find.textContaining('SUPABASE_ANON_KEY'), findsOneWidget);
  });
}
