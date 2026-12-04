import { useState } from 'react';
import { LogOut, Moon, RefreshCw, Server, Shield, Sun, User } from 'lucide-react';
import { Button } from '../components/ui/button.tsx';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/card.tsx';
import { useAuth } from '../context/AuthContext.tsx';
import { useTheme } from '../context/ThemeContext.tsx';
import { formatDateTime } from '../lib/format.ts';

export function SettingsPage() {
  const { user, health, refreshSetupStatus, logout } = useAuth();
  const { theme, setTheme } = useTheme();
  const [refreshingHealth, setRefreshingHealth] = useState(false);

  const handleRefreshHealth = async () => {
    setRefreshingHealth(true);
    try {
      await refreshSetupStatus();
    } finally {
      setRefreshingHealth(false);
    }
  };

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h2 className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
          Workspace Settings
        </h2>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Manage your display preferences, inspect session security, and view server analyzer diagnostics
        </p>
      </div>

      {/* Account Profile */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <User className="h-4 w-4 text-slate-500 dark:text-slate-400" />
            <span>Authenticated Profile</span>
          </CardTitle>
          <CardDescription>Current account details and assigned RBAC role</CardDescription>
        </CardHeader>
        <CardContent className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400">Full Name</div>
            <div className="mt-1 font-medium text-slate-900 dark:text-slate-100">{user?.name || '—'}</div>
          </div>
          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400">Email Address</div>
            <div className="mt-1 font-mono text-xs text-slate-800 dark:text-slate-200">{user?.email || '—'}</div>
          </div>
          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400">Assigned Role</div>
            <div className="mt-1 font-medium text-slate-900 dark:text-slate-100">
              {user?.role === 'admin' ? 'Administrator (Full Policy & Audit Access)' : 'Safety Analyst (Read-Only Policies)'}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400">Last Login</div>
            <div className="mt-1 text-slate-700 dark:text-slate-300">{formatDateTime(user?.lastLoginAt)}</div>
          </div>
        </CardContent>
      </Card>

      {/* Appearance */}
      <Card>
        <CardHeader>
          <CardTitle>Appearance</CardTitle>
          <CardDescription>Choose Light or Dark theme across all VoiceGuard AI dashboards</CardDescription>
        </CardHeader>
        <CardContent className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <button
            type="button"
            onClick={() => setTheme('light')}
            className={`flex items-center gap-3 rounded-lg border p-4 text-left transition-colors cursor-pointer ${
              theme === 'light'
                ? 'border-blue-600 bg-blue-50/70 text-blue-900 dark:bg-blue-950/40 dark:text-blue-200'
                : 'border-slate-200 hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/50'
            }`}
          >
            <Sun className="h-5 w-5 text-amber-500 shrink-0" />
            <div>
              <div className="text-sm font-semibold">Light Mode</div>
              <div className="text-xs text-slate-500 dark:text-slate-400">High-clarity daylight enterprise surface</div>
            </div>
          </button>

          <button
            type="button"
            onClick={() => setTheme('dark')}
            className={`flex items-center gap-3 rounded-lg border p-4 text-left transition-colors cursor-pointer ${
              theme === 'dark'
                ? 'border-blue-600 bg-blue-50/70 text-blue-900 dark:bg-blue-950/40 dark:text-blue-200'
                : 'border-slate-200 hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/50'
            }`}
          >
            <Moon className="h-5 w-5 text-blue-500 shrink-0" />
            <div>
              <div className="text-sm font-semibold">Dark Mode</div>
              <div className="text-xs text-slate-500 dark:text-slate-400">Low-glare slate theme for operations teams</div>
            </div>
          </button>
        </CardContent>
      </Card>

      {/* Read-Only Server Analyzer & Storage Diagnostics */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-4">
          <div>
            <CardTitle className="flex items-center gap-2">
              <Server className="h-4 w-4 text-slate-500 dark:text-slate-400" />
              <span>Server Engine &amp; Storage Diagnostics</span>
            </CardTitle>
            <CardDescription>
              Read-only runtime status reported by <span className="font-mono">/api/health</span>. Model keys remain strictly server-side.
            </CardDescription>
          </div>
          <Button variant="outline" size="sm" onClick={() => void handleRefreshHealth()} disabled={refreshingHealth}>
            <RefreshCw className={`h-3.5 w-3.5 ${refreshingHealth ? 'animate-spin' : ''}`} />
            <span>Check Health</span>
          </Button>
        </CardHeader>
        <CardContent className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-sm">
          <div className="rounded-lg border border-slate-200 p-3.5 dark:border-slate-800">
            <div className="text-xs text-slate-500 dark:text-slate-400">Default Analyzer Mode</div>
            <div className="mt-1 font-mono text-sm font-semibold text-slate-900 dark:text-slate-100">
              {health?.analyzer.defaultMode || '—'}
            </div>
            <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Gemini key: {health?.analyzer.geminiConfigured ? 'Configured server-side' : 'Offline (Rule-Based fallback)'}
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 p-3.5 dark:border-slate-800">
            <div className="text-xs text-slate-500 dark:text-slate-400">Configured Gemini Model</div>
            <div className="mt-1 font-mono text-sm font-semibold text-slate-900 dark:text-slate-100">
              {health?.analyzer.geminiModel || '—'}
            </div>
            <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Service v{health?.version || '1.0.0'}
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 p-3.5 dark:border-slate-800">
            <div className="text-xs text-slate-500 dark:text-slate-400">Database Backend</div>
            <div className="mt-1 font-mono text-sm font-semibold text-slate-900 dark:text-slate-100">
              {health?.db.connected ? health.db.mode : 'Disconnected'}
            </div>
            <div className="mt-1 font-mono text-xs text-slate-500 dark:text-slate-400 truncate">
              DB: {health?.db.name || '—'}
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Session Security */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Shield className="h-4 w-4 text-slate-500 dark:text-slate-400" />
            <span>Session Security</span>
          </CardTitle>
          <CardDescription>
            Authentication tokens are stored exclusively in JavaScript memory (never written to browser storage) to mitigate XSS token theft.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap items-center justify-between gap-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Refreshing the browser clears the in-memory JWT and requires signing back in.
          </p>
          <Button variant="destructive" size="sm" onClick={logout}>
            <LogOut className="h-4 w-4" />
            <span>Sign Out</span>
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
