import React, { useEffect, useState } from 'react';
import { Briefcase, FolderGit2, GraduationCap, HelpCircle, Plus, Save, Sparkles, Trash2, User } from 'lucide-react';
import { api } from '../api';
import type { MasterBankResponse, PersonalProfile } from '../types';

interface ProfileTabProps {
  bank: MasterBankResponse;
  onRefresh: () => Promise<void>;
}

type ProfileSubTab = 'personal' | 'skills' | 'projects' | 'experiences' | 'education' | 'qa';

export function ProfileTab({ bank, onRefresh }: ProfileTabProps) {
  const [subTab, setSubTab] = useState<ProfileSubTab>('personal');
  const [personal, setPersonal] = useState<PersonalProfile>(bank.profile);
  const [rolesInput, setRolesInput] = useState(bank.profile.targetRoles.join(', '));
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Skill add form
  const [bulkSkills, setBulkSkills] = useState('');
  const [skillCategory, setSkillCategory] = useState('Languages & Frameworks');

  // Project add form
  const [projName, setProjName] = useState('');
  const [projTagline, setProjTagline] = useState('');
  const [projUrl, setProjUrl] = useState('');
  const [projRepo, setProjRepo] = useState('');
  const [projTech, setProjTech] = useState('');
  const [projBullets, setProjBullets] = useState('');

  // Experience add form
  const [expCompany, setExpCompany] = useState('');
  const [expRole, setExpRole] = useState('');
  const [expLocation, setExpLocation] = useState('');
  const [expStart, setExpStart] = useState('');
  const [expEnd, setExpEnd] = useState('');
  const [expCurrent, setExpCurrent] = useState(false);
  const [expTech, setExpTech] = useState('');
  const [expBullets, setExpBullets] = useState('');

  // Education add form
  const [eduInst, setEduInst] = useState('');
  const [eduDegree, setEduDegree] = useState('');
  const [eduField, setEduField] = useState('');
  const [eduStart, setEduStart] = useState('');
  const [eduEnd, setEduEnd] = useState('');
  const [eduGpa, setEduGpa] = useState('');

  // QA add form
  const [qaLabel, setQaLabel] = useState('');
  const [qaAnswer, setQaAnswer] = useState('');
  const [qaEdits, setQaEdits] = useState<Record<string, string>>({});

  useEffect(() => {
    setPersonal(bank.profile);
    setRolesInput(bank.profile.targetRoles.join(', '));
    const map: Record<string, string> = {};
    for (const q of bank.qaDefaults) map[q.id] = q.answer;
    setQaEdits(map);
  }, [bank]);

  function notify(msg: string) {
    setErrorMsg(null);
    setStatusMsg(msg);
  }

  function fail(err: unknown) {
    setStatusMsg(null);
    setErrorMsg(err instanceof Error ? err.message : 'Action failed.');
  }

  async function savePersonal(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const payload: PersonalProfile = {
        ...personal,
        targetRoles: rolesInput
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
      };
      await api.put('/api/profile/personal', payload);
      await onRefresh();
      notify('Personal info saved! Every new resume and application will reuse it automatically.');
    } catch (err) {
      fail(err);
    } finally {
      setSaving(false);
    }
  }

  async function addSkills(e: React.FormEvent) {
    e.preventDefault();
    const names = bulkSkills
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (names.length === 0) return;
    try {
      await api.post('/api/profile/skills', {
        items: names.map((name) => ({ name, category: skillCategory, level: 'Proficient' })),
      });
      setBulkSkills('');
      await onRefresh();
      notify(`Added ${names.length} skill(s).`);
    } catch (err) {
      fail(err);
    }
  }

  async function addProject(e: React.FormEvent) {
    e.preventDefault();
    try {
      await api.post('/api/profile/projects', {
        name: projName,
        tagline: projTagline,
        url: projUrl,
        repoUrl: projRepo,
        techStack: projTech.split(',').map((s) => s.trim()).filter(Boolean),
        bullets: projBullets.split('\n').map((s) => s.trim()).filter(Boolean),
      });
      setProjName('');
      setProjTagline('');
      setProjUrl('');
      setProjRepo('');
      setProjTech('');
      setProjBullets('');
      await onRefresh();
      notify('Project saved to your Master Bank.');
    } catch (err) {
      fail(err);
    }
  }

  async function addExperience(e: React.FormEvent) {
    e.preventDefault();
    try {
      await api.post('/api/profile/experiences', {
        company: expCompany,
        role: expRole,
        location: expLocation,
        startDate: expStart,
        endDate: expEnd,
        isCurrent: expCurrent,
        techStack: expTech.split(',').map((s) => s.trim()).filter(Boolean),
        bullets: expBullets.split('\n').map((s) => s.trim()).filter(Boolean),
      });
      setExpCompany('');
      setExpRole('');
      setExpLocation('');
      setExpStart('');
      setExpEnd('');
      setExpCurrent(false);
      setExpTech('');
      setExpBullets('');
      await onRefresh();
      notify('Experience added to your Master Bank.');
    } catch (err) {
      fail(err);
    }
  }

  async function addEducation(e: React.FormEvent) {
    e.preventDefault();
    try {
      await api.post('/api/profile/education', {
        institution: eduInst,
        degree: eduDegree,
        field: eduField,
        startDate: eduStart,
        endDate: eduEnd,
        gpa: eduGpa,
      });
      setEduInst('');
      setEduDegree('');
      setEduField('');
      setEduStart('');
      setEduEnd('');
      setEduGpa('');
      await onRefresh();
      notify('Education added.');
    } catch (err) {
      fail(err);
    }
  }

  async function saveQaRow(id: string, questionLabel: string) {
    try {
      await api.put(`/api/profile/qa/${id}`, { questionLabel, answer: qaEdits[id] || '' });
      await onRefresh();
      notify('Saved Q&A default.');
    } catch (err) {
      fail(err);
    }
  }

  async function addQaRow(e: React.FormEvent) {
    e.preventDefault();
    try {
      await api.post('/api/profile/qa', { questionLabel: qaLabel, answer: qaAnswer });
      setQaLabel('');
      setQaAnswer('');
      await onRefresh();
      notify('Added new screening Q&A.');
    } catch (err) {
      fail(err);
    }
  }

  const tabs: Array<{ id: ProfileSubTab; label: string; icon: React.ComponentType<{ className?: string; 'aria-hidden'?: boolean }> }> = [
    { id: 'personal', label: 'Personal Info', icon: User },
    { id: 'skills', label: `Skills (${bank.skills.length})`, icon: Sparkles },
    { id: 'projects', label: `Projects (${bank.projects.length})`, icon: FolderGit2 },
    { id: 'experiences', label: `Experience (${bank.experiences.length})`, icon: Briefcase },
    { id: 'education', label: `Education (${bank.education.length})`, icon: GraduationCap },
    { id: 'qa', label: 'Screening Q&A', icon: HelpCircle },
  ];

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">One-Time Personal Profile</h1>
        <p className="text-sm text-slate-600 mt-1">
          Save your personal info, skills, projects, and experience once—every tailored resume and job application reuses it automatically.
        </p>
      </div>

      {/* Horizontal scrollable single-row tabs */}
      <div role="tablist" aria-label="Profile sections" className="tabs-scroller border-b border-slate-200 gap-1">
        {tabs.map((t) => {
          const Icon = t.icon;
          const selected = subTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={selected}
              onClick={() => setSubTab(t.id)}
              className={`inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium whitespace-nowrap transition-colors ${
                selected ? 'text-blue-800 font-semibold' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Icon className="size-4" aria-hidden={true} />
              {t.label}
            </button>
          );
        })}
      </div>

      {(statusMsg || errorMsg) && (
        <div
          role="status"
          aria-live="polite"
          className={`rounded-xl border px-4 py-2.5 text-sm font-medium ${
            errorMsg
              ? 'border-red-200 bg-red-50 text-red-800'
              : 'border-emerald-200 bg-emerald-50 text-emerald-800'
          }`}
        >
          {errorMsg || statusMsg}
        </div>
      )}

      {/* Personal Info */}
      {subTab === 'personal' && (
        <form onSubmit={savePersonal} className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-6 shadow-xs space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="flex flex-col gap-1.5">
              <label htmlFor="p-name" className="text-sm font-medium text-slate-700">Full Name</label>
              <input
                id="p-name"
                name="fullName"
                autoComplete="name"
                required
                value={personal.fullName}
                onChange={(e) => setPersonal({ ...personal, fullName: e.target.value })}
                placeholder="Your full name"
                className="rounded-xl border border-slate-300 px-3 py-2"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <label htmlFor="p-email" className="text-sm font-medium text-slate-700">Email</label>
              <input
                id="p-email"
                name="email"
                type="email"
                autoComplete="email"
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                required
                value={personal.email}
                onChange={(e) => setPersonal({ ...personal, email: e.target.value })}
                placeholder="you@example.com"
                className="rounded-xl border border-slate-300 px-3 py-2"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <label htmlFor="p-phone" className="text-sm font-medium text-slate-700">Phone</label>
              <input
                id="p-phone"
                name="phone"
                type="tel"
                autoComplete="tel"
                value={personal.phone}
                onChange={(e) => setPersonal({ ...personal, phone: e.target.value })}
                placeholder="+91 98765 43210"
                className="rounded-xl border border-slate-300 px-3 py-2"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <label htmlFor="p-location" className="text-sm font-medium text-slate-700">City / Country</label>
              <input
                id="p-location"
                name="location"
                value={personal.location}
                onChange={(e) => setPersonal({ ...personal, location: e.target.value })}
                placeholder="Bengaluru, India"
                className="rounded-xl border border-slate-300 px-3 py-2"
              />
            </div>

            <div className="flex flex-col gap-1.5 sm:col-span-2">
              <label htmlFor="p-headline" className="text-sm font-medium text-slate-700">Headline / Default Title</label>
              <input
                id="p-headline"
                name="headline"
                value={personal.headline}
                onChange={(e) => setPersonal({ ...personal, headline: e.target.value })}
                placeholder="Full Stack React & Node.js Developer"
                className="rounded-xl border border-slate-300 px-3 py-2"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <label htmlFor="p-linkedin" className="text-sm font-medium text-slate-700">LinkedIn URL</label>
              <input
                id="p-linkedin"
                name="linkedinUrl"
                type="url"
                autoCorrect="off"
                autoCapitalize="none"
                value={personal.linkedinUrl}
                onChange={(e) => setPersonal({ ...personal, linkedinUrl: e.target.value })}
                placeholder="https://linkedin.com/in/..."
                className="rounded-xl border border-slate-300 px-3 py-2"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <label htmlFor="p-github" className="text-sm font-medium text-slate-700">GitHub URL</label>
              <input
                id="p-github"
                name="githubUrl"
                type="url"
                autoCorrect="off"
                autoCapitalize="none"
                value={personal.githubUrl}
                onChange={(e) => setPersonal({ ...personal, githubUrl: e.target.value })}
                placeholder="https://github.com/..."
                className="rounded-xl border border-slate-300 px-3 py-2"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <label htmlFor="p-portfolio" className="text-sm font-medium text-slate-700">Portfolio URL</label>
              <input
                id="p-portfolio"
                name="portfolioUrl"
                type="url"
                autoCorrect="off"
                autoCapitalize="none"
                value={personal.portfolioUrl}
                onChange={(e) => setPersonal({ ...personal, portfolioUrl: e.target.value })}
                placeholder="https://yoursite.dev"
                className="rounded-xl border border-slate-300 px-3 py-2"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <label htmlFor="p-roles" className="text-sm font-medium text-slate-700">Target Roles (comma-separated)</label>
              <input
                id="p-roles"
                name="targetRoles"
                value={rolesInput}
                onChange={(e) => setRolesInput(e.target.value)}
                placeholder="Frontend Engineer, Full Stack Developer"
                className="rounded-xl border border-slate-300 px-3 py-2"
              />
            </div>

            <div className="flex flex-col gap-1.5 sm:col-span-2">
              <label htmlFor="p-summary" className="text-sm font-medium text-slate-700">Base Professional Summary</label>
              <textarea
                id="p-summary"
                name="summary"
                rows={3}
                value={personal.summary}
                onChange={(e) => setPersonal({ ...personal, summary: e.target.value })}
                placeholder="Brief bio describing your core strengths and experience..."
                className="rounded-xl border border-slate-300 px-3 py-2"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 rounded-xl bg-blue-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-60"
          >
            <Save className="size-4" aria-hidden={true} />
            {saving ? 'Saving...' : 'Save Personal Info'}
          </button>
        </form>
      )}

      {/* Skills */}
      {subTab === 'skills' && (
        <div className="space-y-4">
          <form onSubmit={addSkills} className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-6 shadow-xs space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="sm:col-span-2 flex flex-col gap-1.5">
                <label htmlFor="skills-input" className="text-sm font-medium text-slate-700">
                  Add Skills (comma-separated)
                </label>
                <input
                  id="skills-input"
                  value={bulkSkills}
                  onChange={(e) => setBulkSkills(e.target.value)}
                  placeholder="React, TypeScript, Node.js, Tailwind CSS, SQLite"
                  className="rounded-xl border border-slate-300 px-3 py-2"
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <label htmlFor="skill-cat" className="text-sm font-medium text-slate-700">Category</label>
                <select
                  id="skill-cat"
                  value={skillCategory}
                  onChange={(e) => setSkillCategory(e.target.value)}
                  className="rounded-xl border border-slate-300 bg-white px-3 py-2"
                >
                  <option>Languages & Frameworks</option>
                  <option>Frontend</option>
                  <option>Backend & APIs</option>
                  <option>Databases</option>
                  <option>Cloud & DevOps</option>
                  <option>AI & Tools</option>
                  <option>Other</option>
                </select>
              </div>
            </div>
            <button type="submit" className="inline-flex items-center gap-2 rounded-xl bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800">
              <Plus className="size-4" aria-hidden={true} />
              Add Skills
            </button>
          </form>

          <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-6 shadow-xs">
            <h2 className="text-sm font-semibold text-slate-800 mb-3">Saved Skills ({bank.skills.length})</h2>
            <div className="flex flex-wrap gap-2">
              {bank.skills.map((s) => (
                <span
                  key={s.id}
                  className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-sm text-slate-800"
                >
                  <span>{s.name}</span>
                  <span className="text-xs text-slate-400">({s.category})</span>
                  <button
                    type="button"
                    aria-label={`Remove skill ${s.name}`}
                    onClick={() => api.delete(`/api/profile/skills/${s.id}`).then(onRefresh)}
                    className="text-slate-400 hover:text-red-600 ml-1"
                  >
                    <Trash2 className="size-3.5" aria-hidden={true} />
                  </button>
                </span>
              ))}
              {bank.skills.length === 0 && <p className="text-sm text-slate-500">No skills added yet.</p>}
            </div>
          </div>
        </div>
      )}

      {/* Projects */}
      {subTab === 'projects' && (
        <div className="space-y-4">
          <form onSubmit={addProject} className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-6 shadow-xs space-y-4">
            <h2 className="text-base font-semibold text-slate-900">Add Project to Master Bank</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="flex flex-col gap-1.5">
                <label htmlFor="proj-name" className="text-sm font-medium text-slate-700">Project Name *</label>
                <input id="proj-name" required value={projName} onChange={(e) => setProjName(e.target.value)} className="rounded-xl border border-slate-300 px-3 py-2" />
              </div>
              <div className="flex flex-col gap-1.5">
                <label htmlFor="proj-tag" className="text-sm font-medium text-slate-700">Short Tagline</label>
                <input id="proj-tag" value={projTagline} onChange={(e) => setProjTagline(e.target.value)} placeholder="Real-time analytics dashboard" className="rounded-xl border border-slate-300 px-3 py-2" />
              </div>
              <div className="flex flex-col gap-1.5">
                <label htmlFor="proj-url" className="text-sm font-medium text-slate-700">Live URL</label>
                <input id="proj-url" value={projUrl} onChange={(e) => setProjUrl(e.target.value)} className="rounded-xl border border-slate-300 px-3 py-2" />
              </div>
              <div className="flex flex-col gap-1.5">
                <label htmlFor="proj-repo" className="text-sm font-medium text-slate-700">GitHub Repo URL</label>
                <input id="proj-repo" value={projRepo} onChange={(e) => setProjRepo(e.target.value)} className="rounded-xl border border-slate-300 px-3 py-2" />
              </div>
              <div className="flex flex-col gap-1.5 sm:col-span-2">
                <label htmlFor="proj-tech" className="text-sm font-medium text-slate-700">Tech Stack (comma-separated)</label>
                <input id="proj-tech" value={projTech} onChange={(e) => setProjTech(e.target.value)} placeholder="React, Node.js, PostgreSQL" className="rounded-xl border border-slate-300 px-3 py-2" />
              </div>
              <div className="flex flex-col gap-1.5 sm:col-span-2">
                <label htmlFor="proj-bullets" className="text-sm font-medium text-slate-700">Impact Bullets (one per line)</label>
                <textarea id="proj-bullets" rows={3} value={projBullets} onChange={(e) => setProjBullets(e.target.value)} placeholder="Built REST API serving 5k daily events&#10;Reduced bundle size by 35% with code splitting" className="rounded-xl border border-slate-300 px-3 py-2" />
              </div>
            </div>
            <button type="submit" className="inline-flex items-center gap-2 rounded-xl bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800">
              <Plus className="size-4" aria-hidden={true} />
              Save Project
            </button>
          </form>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {bank.projects.map((p) => (
              <article key={p.id} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="font-semibold text-slate-900">{p.name}</h3>
                    {p.tagline && <p className="text-xs text-slate-600">{p.tagline}</p>}
                  </div>
                  <button
                    type="button"
                    aria-label={`Delete project ${p.name}`}
                    onClick={() => api.delete(`/api/profile/projects/${p.id}`).then(onRefresh)}
                    className="text-slate-400 hover:text-red-600 p-1"
                  >
                    <Trash2 className="size-4" aria-hidden={true} />
                  </button>
                </div>
                {p.techStack.length > 0 && <p className="text-xs text-blue-700 font-medium">{p.techStack.join(' · ')}</p>}
                <ul className="list-disc pl-5 text-sm text-slate-700 space-y-1">
                  {p.bullets.map((b, idx) => <li key={idx}>{b}</li>)}
                </ul>
              </article>
            ))}
          </div>
        </div>
      )}

      {/* Experience */}
      {subTab === 'experiences' && (
        <div className="space-y-4">
          <form onSubmit={addExperience} className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-6 shadow-xs space-y-4">
            <h2 className="text-base font-semibold text-slate-900">Add Work / Internship Experience</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="flex flex-col gap-1.5">
                <label htmlFor="exp-role" className="text-sm font-medium text-slate-700">Job Title / Role *</label>
                <input id="exp-role" required value={expRole} onChange={(e) => setExpRole(e.target.value)} className="rounded-xl border border-slate-300 px-3 py-2" />
              </div>
              <div className="flex flex-col gap-1.5">
                <label htmlFor="exp-company" className="text-sm font-medium text-slate-700">Company *</label>
                <input id="exp-company" required value={expCompany} onChange={(e) => setExpCompany(e.target.value)} className="rounded-xl border border-slate-300 px-3 py-2" />
              </div>
              <div className="flex flex-col gap-1.5">
                <label htmlFor="exp-start" className="text-sm font-medium text-slate-700">Start Date</label>
                <input id="exp-start" value={expStart} onChange={(e) => setExpStart(e.target.value)} placeholder="Jan 2024" className="rounded-xl border border-slate-300 px-3 py-2" />
              </div>
              <div className="flex flex-col gap-1.5">
                <label htmlFor="exp-end" className="text-sm font-medium text-slate-700">End Date</label>
                <input id="exp-end" disabled={expCurrent} value={expEnd} onChange={(e) => setExpEnd(e.target.value)} placeholder="Dec 2025" className="rounded-xl border border-slate-300 px-3 py-2 disabled:bg-slate-100" />
              </div>
              <div className="flex flex-col gap-1.5">
                <label htmlFor="exp-loc" className="text-sm font-medium text-slate-700">Location</label>
                <input id="exp-loc" value={expLocation} onChange={(e) => setExpLocation(e.target.value)} placeholder="Remote" className="rounded-xl border border-slate-300 px-3 py-2" />
              </div>
              <div className="flex items-end pb-2">
                <label className="inline-flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
                  <input type="checkbox" checked={expCurrent} onChange={(e) => setExpCurrent(e.target.checked)} className="size-4 accent-blue-700" />
                  Currently working here
                </label>
              </div>
              <div className="flex flex-col gap-1.5 sm:col-span-2">
                <label htmlFor="exp-tech" className="text-sm font-medium text-slate-700">Tech Stack Used</label>
                <input id="exp-tech" value={expTech} onChange={(e) => setExpTech(e.target.value)} placeholder="React, TypeScript, Express" className="rounded-xl border border-slate-300 px-3 py-2" />
              </div>
              <div className="flex flex-col gap-1.5 sm:col-span-2">
                <label htmlFor="exp-bullets" className="text-sm font-medium text-slate-700">Achievements / Bullets (one per line)</label>
                <textarea id="exp-bullets" rows={3} value={expBullets} onChange={(e) => setExpBullets(e.target.value)} className="rounded-xl border border-slate-300 px-3 py-2" />
              </div>
            </div>
            <button type="submit" className="inline-flex items-center gap-2 rounded-xl bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800">
              <Plus className="size-4" aria-hidden={true} />
              Save Experience
            </button>
          </form>

          <div className="space-y-3">
            {bank.experiences.map((exp) => (
              <article key={exp.id} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="font-semibold text-slate-900">{exp.role} — {exp.company}</h3>
                    <p className="text-xs text-slate-500">
                      {exp.startDate} – {exp.isCurrent ? 'Present' : exp.endDate} {exp.location ? `· ${exp.location}` : ''}
                    </p>
                  </div>
                  <button
                    type="button"
                    aria-label={`Delete experience ${exp.role}`}
                    onClick={() => api.delete(`/api/profile/experiences/${exp.id}`).then(onRefresh)}
                    className="text-slate-400 hover:text-red-600 p-1"
                  >
                    <Trash2 className="size-4" aria-hidden={true} />
                  </button>
                </div>
                <ul className="list-disc pl-5 text-sm text-slate-700 space-y-1">
                  {exp.bullets.map((b, idx) => <li key={idx}>{b}</li>)}
                </ul>
              </article>
            ))}
          </div>
        </div>
      )}

      {/* Education */}
      {subTab === 'education' && (
        <div className="space-y-4">
          <form onSubmit={addEducation} className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-6 shadow-xs space-y-4">
            <h2 className="text-base font-semibold text-slate-900">Add Education</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="flex flex-col gap-1.5">
                <label htmlFor="edu-inst" className="text-sm font-medium text-slate-700">Institution *</label>
                <input id="edu-inst" required value={eduInst} onChange={(e) => setEduInst(e.target.value)} className="rounded-xl border border-slate-300 px-3 py-2" />
              </div>
              <div className="flex flex-col gap-1.5">
                <label htmlFor="edu-deg" className="text-sm font-medium text-slate-700">Degree *</label>
                <input id="edu-deg" required value={eduDegree} onChange={(e) => setEduDegree(e.target.value)} placeholder="B.Tech / B.Sc" className="rounded-xl border border-slate-300 px-3 py-2" />
              </div>
              <div className="flex flex-col gap-1.5">
                <label htmlFor="edu-field" className="text-sm font-medium text-slate-700">Field of Study</label>
                <input id="edu-field" value={eduField} onChange={(e) => setEduField(e.target.value)} placeholder="Computer Science" className="rounded-xl border border-slate-300 px-3 py-2" />
              </div>
              <div className="flex flex-col gap-1.5">
                <label htmlFor="edu-gpa" className="text-sm font-medium text-slate-700">GPA / Score (optional)</label>
                <input id="edu-gpa" value={eduGpa} onChange={(e) => setEduGpa(e.target.value)} placeholder="8.6 / 10" className="rounded-xl border border-slate-300 px-3 py-2" />
              </div>
              <div className="flex flex-col gap-1.5">
                <label htmlFor="edu-start" className="text-sm font-medium text-slate-700">Start Year</label>
                <input id="edu-start" value={eduStart} onChange={(e) => setEduStart(e.target.value)} placeholder="2021" className="rounded-xl border border-slate-300 px-3 py-2" />
              </div>
              <div className="flex flex-col gap-1.5">
                <label htmlFor="edu-end" className="text-sm font-medium text-slate-700">Graduation Year</label>
                <input id="edu-end" value={eduEnd} onChange={(e) => setEduEnd(e.target.value)} placeholder="2025" className="rounded-xl border border-slate-300 px-3 py-2" />
              </div>
            </div>
            <button type="submit" className="inline-flex items-center gap-2 rounded-xl bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800">
              <Plus className="size-4" aria-hidden={true} />
              Save Education
            </button>
          </form>

          <div className="space-y-3">
            {bank.education.map((edu) => (
              <article key={edu.id} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs flex items-center justify-between gap-4">
                <div>
                  <h3 className="font-semibold text-slate-900">{edu.degree} {edu.field ? `in ${edu.field}` : ''}</h3>
                  <p className="text-sm text-slate-600">{edu.institution} · {edu.startDate}–{edu.endDate} {edu.gpa ? `· GPA ${edu.gpa}` : ''}</p>
                </div>
                <button
                  type="button"
                  aria-label={`Delete education ${edu.degree}`}
                  onClick={() => api.delete(`/api/profile/education/${edu.id}`).then(onRefresh)}
                  className="text-slate-400 hover:text-red-600 p-1"
                >
                  <Trash2 className="size-4" aria-hidden={true} />
                </button>
              </article>
            ))}
          </div>
        </div>
      )}

      {/* Screening Q&A */}
      {subTab === 'qa' && (
        <div className="space-y-4">
          <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-6 shadow-xs space-y-4">
            <h2 className="text-base font-semibold text-slate-900">Reusable Application Screening Answers</h2>
            <p className="text-sm text-slate-600">Used automatically by the Playwright Apply Copilot when filling job forms.</p>
            <div className="space-y-3">
              {bank.qaDefaults.map((q) => (
                <div key={q.id} className="rounded-xl border border-slate-200 p-3 space-y-2">
                  <label htmlFor={`qa-${q.id}`} className="text-sm font-medium text-slate-800 block">
                    {q.questionLabel}
                  </label>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      id={`qa-${q.id}`}
                      value={qaEdits[q.id] ?? ''}
                      onChange={(e) => setQaEdits({ ...qaEdits, [q.id]: e.target.value })}
                      className="flex-1 rounded-xl border border-slate-300 px-3 py-2 text-sm"
                    />
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => saveQaRow(q.id, q.questionLabel)}
                        className="rounded-xl bg-slate-900 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-800"
                      >
                        Save
                      </button>
                      <button
                        type="button"
                        aria-label={`Delete question ${q.questionLabel}`}
                        onClick={() => api.delete(`/api/profile/qa/${q.id}`).then(onRefresh)}
                        className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700"
                      >
                        <Trash2 className="size-4" aria-hidden={true} />
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <form onSubmit={addQaRow} className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-6 shadow-xs space-y-3">
            <h3 className="text-sm font-semibold text-slate-900">Add Custom Q&amp;A</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input required value={qaLabel} onChange={(e) => setQaLabel(e.target.value)} placeholder="Question (e.g., Current CTC)" className="rounded-xl border border-slate-300 px-3 py-2" />
              <input value={qaAnswer} onChange={(e) => setQaAnswer(e.target.value)} placeholder="Default answer" className="rounded-xl border border-slate-300 px-3 py-2" />
            </div>
            <button type="submit" className="inline-flex items-center gap-2 rounded-xl bg-blue-700 px-4 py-2 text-sm font-semibold text-white">
              <Plus className="size-4" aria-hidden={true} />
              Add Question
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
