import { LogOut } from 'lucide-react';
import { PasswordForm } from '../components/PasswordForm.jsx';
import { Button } from '../components/ui/index.js';
import { useAuth } from '../hooks/useAuth.jsx';
import { useI18n } from '../i18n/index.jsx';
import { AuthHeading, AuthLayout } from './LoginPage.jsx';

export function FirstPasswordPage() {
  const { t } = useI18n();
  const { user, logout } = useAuth();
  return (
    <AuthLayout>
      <div className="space-y-5">
        <AuthHeading title={t('account.firstTitle')} description={t('account.firstDesc', { name: user.username })} />
        <PasswordForm />
        <Button variant="ghost" size="sm" icon={LogOut} onClick={logout}>
          {t('sidebar.logout')}
        </Button>
      </div>
    </AuthLayout>
  );
}
