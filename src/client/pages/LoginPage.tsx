import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { KeyRound, Moon, ShieldCheck, Sun } from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { useTheme } from '../context/ThemeContext.tsx';
import { extractApiError } from '../services/api.ts';
import { Button } from '../components/ui/button.tsx';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/card.tsx';
import { Input, Label } from '../components/ui/fields.tsx';

export function LoginPage() {
  const { login, bootstrapAdmin, setupStatus } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const navigate = useNavigate();

  const [mode, setMode] = useState<'login' | 'claim'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const canClaimAdmin = setupStatus && !setupStatus.adminClaimed;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      if (mode === 'claim') {
        await bootstrapAdmin(email.trim() || undefined, password);
      } else {
        await login(email.trim(), password);
      }
      navigate('/', { replace: true });
    } catch (err) {
      setError(extractApiError(err, 'Authentication failed'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100 flex flex-col">
      <div className="flex items-center justify-between px-6 py-4 max-w-6xl w-full mx-auto">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-600 text-white">
            <ShieldCheck className="h-4.5 w-4.5" />
          </div>
          <span className="text-base font-bold tracking-tight">VoiceGuard AI</span>
        </div>
        <button
          type="button"
          onClick={toggleTheme}
          aria-label="Toggle theme"
          className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 cursor-pointer"
        >
          {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
        </button>
      </div>

      <div className="flex-1 flex items-center justify-center p-6">
        <div className="grid w-full max-w-4xl grid-cols-1 lg:grid-cols-12 gap-8 items-center">
          <div className="lg:col-span-6 space-y-4">
            <h1 className="text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-100 [text-wrap:balance]">
              AI Voice Agent Safety &amp; Invariant Verification
            </h1>
            <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-400">
              Audit autonomous voice agent conversations for PII leaks, medical or financial compliance
              risks, abusive speech, and unauthorized promises with verifiable evidence grounding.
            </p>
            <div className="pt-2 space-y-2 text-xs text-slate-600 dark:text-slate-400">
              <div>Deterministic safety scoring (0–100) paired with policy evidence</div>
              <div>Automatic critical violation alerts and server-side audit logs</div>
              <div>Dual-engine auditing with Gemini structured outputs and rule fallback</div>
            </div>
          </div>

          <div className="lg:col-span-6">
            <Card>
              <CardHeader>
                <CardTitle>
                  {mode === 'claim' ? 'Claim Initial Admin Account' : 'Sign in to VoiceGuard'}
                </CardTitle>
                <CardDescription>
                  {mode === 'claim'
                    ? `First-run setup for ${setupStatus?.adminEmail || 'admin account'}`
                    : 'Enter your analyst or administrator credentials'}
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                {canClaimAdmin && (
                  <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800">
                    <button
                      type="button"
                      onClick={() => {
                        setMode('login');
                        setError(null);
                      }}
                      className={`flex-1 py-1.5 px-3 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                        mode === 'login'
                          ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-slate-100'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      Sign In
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMode('claim');
                        setEmail(setupStatus?.adminEmail || '');
                        setError(null);
                      }}
                      className={`flex-1 py-1.5 px-3 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                        mode === 'claim'
                          ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-slate-100'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      Claim Admin
                    </button>
                  </div>
                )}

                {error && (
                  <div
                    role="alert"
                    className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
                  >
                    {error}
                  </div>
                )}

                <form onSubmit={handleSubmit} className="space-y-4">
                  <div>
                    <Label htmlFor="login-email">Email</Label>
                    <Input
                      id="login-email"
                      type="email"
                      required
                      autoComplete="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder={setupStatus?.adminEmail || 'analyst@company.com'}
                    />
                  </div>
                  <div>
                    <Label htmlFor="login-password">
                      {mode === 'claim' ? 'New Admin Password (min 8 chars)' : 'Password'}
                    </Label>
                    <Input
                      id="login-password"
                      type="password"
                      required
                      minLength={mode === 'claim' ? 8 : 1}
                      autoComplete={mode === 'claim' ? 'new-password' : 'current-password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Enter your password"
                    />
                  </div>

                  <Button type="submit" className="w-full" disabled={submitting}>
                    <KeyRound className="h-4 w-4" />
                    <span>
                      {submitting
                        ? 'Authenticating...'
                        : mode === 'claim'
                          ? 'Claim Admin & Sign In'
                          : 'Sign In'}
                    </span>
                  </Button>
                </form>

                <div className="pt-2 border-t border-slate-200 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-400 flex items-center justify-between">
                  <span>Need an analyst account?</span>
                  <Link
                    to="/register"
                    className="font-medium text-blue-600 hover:text-blue-700 dark:text-blue-400 dark:hover:text-blue-300"
                  >
                    Create analyst account
                  </Link>
                </div>
              </CardContent>
            </Card>
          </div>
        </div>
      </div>
    </div>
  );
}
