import { useCallback, useEffect, useState } from 'react';
import { api } from './api';
import { ApiKeysTab } from './components/ApiKeysTab';
import { ApplicationsTab } from './components/ApplicationsTab';
import { NavShell } from './components/NavShell';
import { ProfileTab } from './components/ProfileTab';
import { ResumeStudioTab } from './components/ResumeStudioTab';
import { SettingsTab } from './components/SettingsTab';
import type {
  ApplicationRecord,
  MaskedApiKey,
  MasterBankResponse,
  NavTabId,
} from './types';

const EMPTY_BANK: MasterBankResponse = {
  profile: {
    fullName: '',
    email: '',
    phone: '',
    location: '',
    headline: '',
    summary: '',
    linkedinUrl: '',
    githubUrl: '',
    portfolioUrl: '',
    targetRoles: [],
  },
  experiences: [],
  projects: [],
  skills: [],
  education: [],
  qaDefaults: [],
};

export function App() {
  const [activeTab, setActiveTab] = useState<NavTabId>('studio');
  const [keys, setKeys] = useState<MaskedApiKey[]>([]);
  const [model, setModel] = useState('gemini-3.5-flash-lite');
  const [bank, setBank] = useState<MasterBankResponse>(EMPTY_BANK);
  const [applications, setApplications] = useState<ApplicationRecord[]>([]);

  const refreshKeys = useCallback(async () => {
    const res = await api.get<{ keys: MaskedApiKey[]; model: string }>('/api/keys');
    setKeys(res.keys);
    setModel(res.model);
  }, []);

  const refreshProfile = useCallback(async () => {
    const res = await api.get<MasterBankResponse>('/api/profile');
    setBank(res);
  }, []);

  const refreshApplications = useCallback(async () => {
    const res = await api.get<{ applications: ApplicationRecord[] }>('/api/applications');
    setApplications(res.applications);
  }, []);

  useEffect(() => {
    void Promise.all([refreshKeys(), refreshProfile(), refreshApplications()]).catch(() => {});
  }, [refreshKeys, refreshProfile, refreshApplications]);

  const readyKeysCount = keys.filter((k) => k.enabled && k.status !== 'disabled').length;

  return (
    <NavShell activeTab={activeTab} onSelectTab={setActiveTab} readyKeysCount={readyKeysCount}>
      {activeTab === 'studio' && (
        <ResumeStudioTab
          readyKeysCount={readyKeysCount}
          hasPersonalName={Boolean(bank.profile.fullName.trim())}
          onGoToTab={(tab) => setActiveTab(tab)}
          onApplicationChanged={refreshApplications}
        />
      )}

      {activeTab === 'profile' && <ProfileTab bank={bank} onRefresh={refreshProfile} />}

      {activeTab === 'applications' && (
        <ApplicationsTab applications={applications} onRefresh={refreshApplications} />
      )}

      {activeTab === 'keys' && <ApiKeysTab keys={keys} model={model} onRefresh={refreshKeys} />}

      {activeTab === 'settings' && <SettingsTab />}
    </NavShell>
  );
}

export default App;
