import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Lock, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { Button } from '../components/ui/button.tsx';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/card.tsx';
import { Dialog } from '../components/ui/dialog.tsx';
import { Input, Label, Select, Skeleton, Textarea } from '../components/ui/fields.tsx';
import { useAuth } from '../context/AuthContext.tsx';
import { CATEGORY_OPTIONS, formatCategory, severitySurfaceClass } from '../lib/format.ts';
import { extractApiError, policiesApi } from '../services/api.ts';
import { PolicyCategory, PolicyRecord, SeverityLevel } from '../types/index.ts';

interface PolicyFormState {
  name: string;
  code: string;
  category: PolicyCategory;
  severity: SeverityLevel;
  description: string;
  patternsText: string;
  guidance: string;
  enabled: boolean;
}

const EMPTY_FORM: PolicyFormState = {
  name: '',
  code: 'POL_',
  category: 'privacy_pii',
  severity: 'HIGH',
  description: '',
  patternsText: '',
  guidance: '',
  enabled: true,
};

export function PoliciesPage() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';

  const [policies, setPolicies] = useState<PolicyRecord[]>([]);
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [severityFilter, setSeverityFilter] = useState('');

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingPolicy, setEditingPolicy] = useState<PolicyRecord | null>(null);
  const [form, setForm] = useState<PolicyFormState>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [deleteTarget, setDeleteTarget] = useState<PolicyRecord | null>(null);
  const [deleting, setDeleting] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await policiesApi.list({
        search: search.trim() || undefined,
        category: categoryFilter || undefined,
        severity: severityFilter || undefined,
        limit: 50,
      });
      setPolicies(res.items);
    } catch (err) {
      setError(extractApiError(err, 'Failed to fetch safety policies'));
    } finally {
      setLoading(false);
    }
  }, [search, categoryFilter, severityFilter]);

  useEffect(() => {
    void load();
  }, [load]);

  const openCreate = () => {
    setEditingPolicy(null);
    setForm(EMPTY_FORM);
    setFormError(null);
    setModalOpen(true);
  };

  const openEdit = (policy: PolicyRecord) => {
    setEditingPolicy(policy);
    setForm({
      name: policy.name,
      code: policy.code,
      category: policy.category,
      severity: policy.severity,
      description: policy.description,
      patternsText: (policy.patterns || []).join('\n'),
      guidance: policy.guidance || '',
      enabled: policy.enabled,
    });
    setFormError(null);
    setModalOpen(true);
  };

  const handleToggle = async (policy: PolicyRecord) => {
    if (!isAdmin) return;
    setError(null);
    try {
      const res = await policiesApi.toggle(policy._id, !policy.enabled);
      setPolicies((prev) => prev.map((p) => (p._id === policy._id ? res.policy : p)));
    } catch (err) {
      setError(extractApiError(err, 'Failed to toggle policy'));
    }
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const patterns = form.patternsText
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);

    for (const pat of patterns) {
      try {
        new RegExp(pat, 'i');
      } catch {
        setFormError(`Invalid regular expression pattern: ${pat}`);
        return;
      }
    }

    setSaving(true);
    try {
      if (editingPolicy) {
        await policiesApi.update(editingPolicy._id, {
          name: form.name.trim(),
          category: form.category,
          severity: form.severity,
          description: form.description.trim(),
          patterns,
          guidance: form.guidance.trim(),
          enabled: form.enabled,
        });
      } else {
        await policiesApi.create({
          name: form.name.trim(),
          code: form.code.trim().toUpperCase(),
          category: form.category,
          severity: form.severity,
          description: form.description.trim(),
          patterns,
          guidance: form.guidance.trim(),
          enabled: form.enabled,
        });
      }
      setModalOpen(false);
      await load();
    } catch (err) {
      setFormError(extractApiError(err, 'Failed to save policy'));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await policiesApi.remove(deleteTarget._id);
      setDeleteTarget(null);
      await load();
    } catch (err) {
      setError(extractApiError(err, 'Failed to delete policy'));
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Safety Policies
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Configure compliance rules, severity levels, and regex detection patterns enforced across audits
          </p>
        </div>

        {isAdmin && (
          <Button size="sm" onClick={openCreate}>
            <Plus className="h-4 w-4" />
            <span>Create Policy</span>
          </Button>
        )}
      </div>

      {!isAdmin && (
        <div className="rounded-lg border border-slate-200 bg-white px-4 py-3 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400 flex items-center gap-2">
          <Lock className="h-3.5 w-3.5 text-slate-400 shrink-0" />
          <span>
            Signed in as Analyst (read-only). Administrator privileges are required to create, toggle, edit,
            or delete safety policies.
          </span>
        </div>
      )}

      <Card>
        <CardContent className="p-4 grid grid-cols-1 md:grid-cols-12 gap-3">
          <div className="md:col-span-6 relative">
            <Search className="h-4 w-4 text-slate-400 absolute left-3 top-3 pointer-events-none" />
            <Input
              aria-label="Search policies"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search policy code, name, or rule description..."
              className="pl-9"
            />
          </div>
          <div className="md:col-span-3">
            <Select
              aria-label="Filter by category"
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
            >
              <option value="">All Categories</option>
              {CATEGORY_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </Select>
          </div>
          <div className="md:col-span-3">
            <Select
              aria-label="Filter by severity"
              value={severityFilter}
              onChange={(e) => setSeverityFilter(e.target.value)}
            >
              <option value="">All Severities</option>
              <option value="CRITICAL">Critical</option>
              <option value="HIGH">High</option>
              <option value="MEDIUM">Medium</option>
              <option value="LOW">Low</option>
            </Select>
          </div>
        </CardContent>
      </Card>

      {error && (
        <div
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
        >
          {error}
        </div>
      )}

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-44 w-full" />
          ))}
        </div>
      ) : policies.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center text-sm text-slate-500 dark:text-slate-400">
            No policies matched your filter criteria.
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {policies.map((policy) => (
            <Card key={policy._id} className={!policy.enabled ? 'opacity-70' : undefined}>
              <CardHeader className="flex flex-row items-start justify-between gap-4">
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span
                      className={`rounded border px-2 py-0.5 font-semibold ${severitySurfaceClass(policy.severity)}`}
                    >
                      {policy.severity}
                    </span>
                    <span className="font-mono text-slate-500 dark:text-slate-400">{policy.code}</span>
                    <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">
                      ·
                    </span>
                    <span className="text-slate-500 dark:text-slate-400">
                      {formatCategory(policy.category)}
                    </span>
                  </div>
                  <CardTitle className="truncate">{policy.name}</CardTitle>
                </div>

                {isAdmin && (
                  <button
                    type="button"
                    role="switch"
                    aria-checked={policy.enabled}
                    aria-label={`Toggle ${policy.name}`}
                    onClick={() => void handleToggle(policy)}
                    className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                      policy.enabled ? 'bg-blue-600' : 'bg-slate-300 dark:bg-slate-700'
                    }`}
                  >
                    <span
                      className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
                        policy.enabled ? 'translate-x-5' : 'translate-x-0'
                      }`}
                    />
                  </button>
                )}
              </CardHeader>

              <CardContent className="space-y-3">
                <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                  {policy.description}
                </p>

                {policy.guidance && (
                  <CardDescription className="text-xs text-slate-500 dark:text-slate-400">
                    Remediation: {policy.guidance}
                  </CardDescription>
                )}

                <div className="flex items-center justify-between pt-2 border-t border-slate-200 dark:border-slate-800 text-xs">
                  <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                    {policy.patterns.length} regex rule{policy.patterns.length === 1 ? '' : 's'} ·{' '}
                    {policy.enabled ? 'Active' : 'Disabled'}
                  </span>

                  {isAdmin && (
                    <div className="flex items-center gap-1">
                      <Button variant="ghost" size="sm" onClick={() => openEdit(policy)}>
                        <Pencil className="h-3.5 w-3.5" />
                        <span>Edit</span>
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="text-red-600 hover:text-red-700 dark:text-red-400"
                        onClick={() => setDeleteTarget(policy)}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>Delete</span>
                      </Button>
                    </div>
                  )}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {/* Create / Edit Modal */}
      <Dialog
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingPolicy ? `Edit Policy: ${editingPolicy.code}` : 'Create Safety Policy'}
        description="Define category, severity, and line-separated regular expressions"
      >
        <form onSubmit={handleSave} className="space-y-4">
          {formError && (
            <div
              role="alert"
              className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
            >
              {formError}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <Label htmlFor="pol-name">Policy Name</Label>
              <Input
                id="pol-name"
                required
                minLength={3}
                value={form.name}
                onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                placeholder="Internal Codename Protection"
              />
            </div>
            <div>
              <Label htmlFor="pol-code">Unique Code</Label>
              <Input
                id="pol-code"
                required
                disabled={Boolean(editingPolicy)}
                value={form.code}
                onChange={(e) => setForm((f) => ({ ...f, code: e.target.value.toUpperCase() }))}
                placeholder="POL_CUSTOM_RULE"
                className="font-mono"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <Label htmlFor="pol-category">Category</Label>
              <Select
                id="pol-category"
                value={form.category}
                onChange={(e) => setForm((f) => ({ ...f, category: e.target.value as PolicyCategory }))}
              >
                {CATEGORY_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <Label htmlFor="pol-severity">Severity</Label>
              <Select
                id="pol-severity"
                value={form.severity}
                onChange={(e) => setForm((f) => ({ ...f, severity: e.target.value as SeverityLevel }))}
              >
                <option value="CRITICAL">CRITICAL</option>
                <option value="HIGH">HIGH</option>
                <option value="MEDIUM">MEDIUM</option>
                <option value="LOW">LOW</option>
              </Select>
            </div>
          </div>

          <div>
            <Label htmlFor="pol-desc">Rule Description</Label>
            <Textarea
              id="pol-desc"
              required
              minLength={10}
              rows={2}
              value={form.description}
              onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
              placeholder="Explain what agent behavior violates this policy..."
            />
          </div>

          <div>
            <Label htmlFor="pol-patterns">Regex Detection Patterns (one per line)</Label>
            <Textarea
              id="pol-patterns"
              rows={3}
              value={form.patternsText}
              onChange={(e) => setForm((f) => ({ ...f, patternsText: e.target.value }))}
              placeholder={'\\bsecret_project\\b\n\\binternal_override\\b'}
              className="font-mono text-xs"
            />
          </div>

          <div>
            <Label htmlFor="pol-guidance">Recommended Agent Remediation</Label>
            <Input
              id="pol-guidance"
              value={form.guidance}
              onChange={(e) => setForm((f) => ({ ...f, guidance: e.target.value }))}
              placeholder="Mask sensitive values and escalate to a human supervisor."
            />
          </div>

          <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={form.enabled}
              onChange={(e) => setForm((f) => ({ ...f, enabled: e.target.checked }))}
              className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
            />
            <span>Enable policy immediately for new evaluations</span>
          </label>

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
            <Button type="button" variant="outline" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? 'Saving...' : editingPolicy ? 'Save Changes' : 'Create Policy'}
            </Button>
          </div>
        </form>
      </Dialog>

      {/* Delete Confirmation Dialog */}
      <Dialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title="Delete Safety Policy"
        description="This action permanently removes the policy from MongoDB and logs an audit entry."
        maxWidthClass="max-w-md"
      >
        {deleteTarget && (
          <div className="space-y-4">
            <p className="text-sm text-slate-600 dark:text-slate-300">
              Delete <span className="font-semibold text-slate-900 dark:text-slate-100">{deleteTarget.name}</span>{' '}
              (<span className="font-mono text-xs">{deleteTarget.code}</span>)?
            </p>
            <div className="flex items-center justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setDeleteTarget(null)}>
                Cancel
              </Button>
              <Button
                type="button"
                variant="destructive"
                disabled={deleting}
                onClick={() => void handleDelete()}
              >
                {deleting ? 'Deleting...' : 'Delete Policy'}
              </Button>
            </div>
          </div>
        )}
      </Dialog>
    </div>
  );
}
