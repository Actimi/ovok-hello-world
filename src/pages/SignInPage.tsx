// SPDX-FileCopyrightText: Copyright Orangebot, Inc. and Medplum contributors
// SPDX-License-Identifier: Apache-2.0
import { Box, Button, PasswordInput, Select, Text, TextInput, Title } from '@mantine/core';
import { useMedplum } from '@medplum/react';
import type { JSX } from 'react';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { useOvok } from '../utils/ovokClient';
import type { LoginStartResponse, LoginTokenResponse } from '../utils/ovokClient';
import { completeLogin, startLogin, submitMfa } from '../utils/ovokClient';
import { generatePKCE, getStoredPKCE, storePKCE } from '../utils/pkce';

type Step = 'email' | 'mfa' | 'tenant';

export function SignInPage(): JSX.Element {
  const navigate = useNavigate();
  const medplum = useMedplum();
  const ovok = useOvok();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [mfaCode, setMfaCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [step, setStep] = useState<Step>('email');
  const [loginId, setLoginId] = useState<string | null>(null);
  const [sessionCode, setSessionCode] = useState<string | null>(null);
  const [profiles, setProfiles] = useState<LoginStartResponse['profiles']>([]);
  const [selectedTenantCode, setSelectedTenantCode] = useState<string>('');

  useEffect(() => {
    const run = async () => {
      const pkce = await generatePKCE();
      storePKCE(pkce);
    };
    run();
  }, [ovok]);

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      let pkce = getStoredPKCE();
      if (!pkce) {
        pkce = await generatePKCE();
        storePKCE(pkce);
      }
      const res = await startLogin(email, password, pkce.codeChallenge);
      if (res.nextStep === 'mfa' && res.loginId) {
        setLoginId(res.loginId);
        setStep('mfa');
      } else if (res.nextStep === 'token' && res.sessionCode && res.profiles?.length) {
        setSessionCode(res.sessionCode);
        setProfiles(res.profiles);
        setSelectedTenantCode(res.profiles[0]?.tenantCode ?? '');
        setStep('tenant');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign in failed');
    } finally {
      setLoading(false);
    }
  };

  const handleMfaSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!loginId) return;
    setError(null);
    setLoading(true);
    try {
      const res = await submitMfa(mfaCode, loginId);
      setSessionCode(res.sessionCode);
      setProfiles(res.profiles);
      setSelectedTenantCode(res.profiles[0]?.tenantCode ?? '');
      setStep('tenant');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Verification failed');
    } finally {
      setLoading(false);
    }
  };

  const handleTenantComplete = async () => {
    const pkce = getStoredPKCE();
    if (!sessionCode || !pkce || !selectedTenantCode) return;
    setError(null);
    setLoading(true);
    try {
      const tokenRes: LoginTokenResponse = await completeLogin(
        sessionCode,
        pkce.codeVerifier,
        selectedTenantCode
      );
      await medplum.setActiveLogin({
        accessToken: tokenRes.accessToken,
        refreshToken: tokenRes.refreshToken,
        project: tokenRes.project,
        profile: tokenRes.profile,
      });
      navigate('/');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign in failed');
    } finally {
      setLoading(false);
    }
  };

  const goBack = () => {
    setError(null);
    if (step === 'mfa') {
      setStep('email');
      setMfaCode('');
      setLoginId(null);
    } else if (step === 'tenant') {
      setStep('email');
      setSessionCode(null);
      setProfiles([]);
    }
  };

  const singleProfile = profiles?.length === 1;
  const tenantOptions = profiles ?? [];

  return (
    <Box p="md" maw={400} mx="auto" style={{ paddingTop: '2rem' }}>
      <Title order={3} mb="lg">
        Sign in to Ovok
      </Title>

      {step === 'email' && (
        <form onSubmit={handleEmailSubmit}>
          <TextInput
            label="Email"
            type="email"
            placeholder="you@example.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            autoComplete="email"
            mb="sm"
          />
          <PasswordInput
            label="Password"
            placeholder="Password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            autoComplete="current-password"
            mb="md"
          />
          {error && (
            <Text c="red" size="sm" mb="sm">
              {error}
            </Text>
          )}
          <Button type="submit" fullWidth loading={loading}>
            Sign in
          </Button>
        </form>
      )}

      {step === 'mfa' && (
        <form onSubmit={handleMfaSubmit}>
          <TextInput
            label="Verification code"
            placeholder="Enter code"
            value={mfaCode}
            onChange={(e) => setMfaCode(e.target.value)}
            required
            autoComplete="one-time-code"
            mb="md"
          />
          {error && (
            <Text c="red" size="sm" mb="sm">
              {error}
            </Text>
          )}
          <Button type="submit" fullWidth loading={loading} mb="xs">
            Verify
          </Button>
          <Button variant="subtle" fullWidth onClick={goBack}>
            Back
          </Button>
        </form>
      )}

      {step === 'tenant' && (
        <>
          {singleProfile ? (
            <Box mb="md">
              <Text size="sm" c="dimmed">
                Signing in as {tenantOptions[0]?.profile?.name?.[0]?.given?.join(' ')}{' '}
                {tenantOptions[0]?.profile?.name?.[0]?.family}
              </Text>
            </Box>
          ) : (
            <Select
              label="Account"
              description="Select an account to continue"
              data={tenantOptions.map((p) => ({
                value: p.tenantCode,
                label: p.project?.name ?? p.tenantCode,
              }))}
              value={selectedTenantCode}
              onChange={(v) => v && setSelectedTenantCode(v)}
              mb="md"
            />
          )}
          {error && (
            <Text c="red" size="sm" mb="sm">
              {error}
            </Text>
          )}
          <Button fullWidth loading={loading} onClick={handleTenantComplete} mb="xs">
            Continue
          </Button>
          <Button variant="subtle" fullWidth onClick={goBack}>
            Back
          </Button>
        </>
      )}
    </Box>
  );
}
