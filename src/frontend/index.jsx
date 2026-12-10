import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Text, Heading, Button, ButtonGroup, Stack, Inline, Lozenge,
  SectionMessage, Textfield, Label, UserPicker, Spinner, DynamicTable,
} from '@forge/react';
import { invoke } from '@forge/bridge';

const STAGE_LOZENGE = {
  active: ['success', 'ACTIVE'],
  reminded: ['inprogress', 'REMINDED'],
  warned: ['moved', 'SUCCESSOR WARNED'],
  grace: ['removed', 'GRACE PERIOD'],
  executed: ['default', 'TRANSFERRED'],
};

function PolicyCard({ policy, onAction, busy }) {
  const [appearance, label] = STAGE_LOZENGE[policy.computedStage] || STAGE_LOZENGE.active;
  return (
    <Stack space="space.100">
      <Inline space="space.100" alignBlock="center">
        <Heading size="small">{policy.ownerName} → {policy.successorName}</Heading>
        <Lozenge appearance={appearance}>{label}</Lozenge>
      </Inline>
      <Text>
        Silent {policy.silentDays}d of {policy.inactivityDays}d (+{policy.graceDays}d grace) ·
        scope: {policy.scope}
        {policy.demoClockOffsetDays ? ` · demo clock +${policy.demoClockOffsetDays}d` : ''}
        {policy.transfers?.length ? ` · ${policy.transfers.length} item(s) transferred` : ''}
      </Text>
      <ButtonGroup>
        <Button appearance="primary" isDisabled={busy} onClick={() => onAction('checkIn', { policyId: policy.id })}>
          I'm here (proof-of-life)
        </Button>
        <Button isDisabled={busy} onClick={() => onAction('veto', { policyId: policy.id })}>
          Guardian veto
        </Button>
        <Button isDisabled={busy} onClick={() => onAction('demoAdvance', { policyId: policy.id, days: 7 })}>
          Demo: +7 days & sweep
        </Button>
        <Button appearance="subtle" isDisabled={busy} onClick={() => onAction('deletePolicy', { policyId: policy.id })}>
          Delete
        </Button>
      </ButtonGroup>
    </Stack>
  );
}

function CreatePolicy({ onAction, busy }) {
  const [successor, setSuccessor] = useState(null);
  const [days, setDays] = useState('14');
  const [grace, setGrace] = useState('2');
  return (
    <Stack space="space.100">
      <Heading size="small">New succession policy</Heading>
      <Text>
        If you show no proof-of-life (check-in, issue activity, page edits) for the
        inactivity window, AfterSignal reminds you, warns your successor, opens a
        grace period for vetoes, then reassigns your open issues and pages.
      </Text>
      <Label labelFor="successor">Successor</Label>
      <UserPicker id="successor" name="successor" onChange={(u) => setSuccessor(u)} />
      <Label labelFor="days">Inactivity days</Label>
      <Textfield id="days" name="days" value={days} onChange={(e) => setDays(e.target.value)} />
      <Label labelFor="grace">Grace days</Label>
      <Textfield id="grace" name="grace" value={grace} onChange={(e) => setGrace(e.target.value)} />
      <Button
        appearance="primary"
        isDisabled={busy || !successor}
        onClick={() => onAction('savePolicy', {
          successorAccountId: successor?.id || successor?.accountId,
          successorName: successor?.name || successor?.displayName,
          inactivityDays: Number(days),
          graceDays: Number(grace),
          scope: 'both',
        })}
      >
        Create policy
      </Button>
    </Stack>
  );
}

const App = () => {
  const [state, setState] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = async () => {
    try { setState(await invoke('getState')); }
    catch (e) { setError(String(e?.message || e)); }
  };
  useEffect(() => { load(); }, []);

  const onAction = async (name, payload) => {
    setBusy(true); setError(null);
    try { await invoke(name, payload); await load(); }
    catch (e) { setError(String(e?.message || e)); }
    finally { setBusy(false); }
  };

  if (!state && error) return (<Stack space="space.200"><Heading size="medium">AfterSignal</Heading><SectionMessage appearance="error"><Text>{error}</Text></SectionMessage><Button appearance="primary" onClick={load}>Retry</Button></Stack>);
  if (!state) return <Spinner label="Loading AfterSignal" />;

  return (
    <Stack space="space.200">
      <Heading size="medium">AfterSignal — succession for teams</Heading>
      <Text>What happens to your tickets and docs when you disappear? They reach the person you chose.</Text>
      {error && <SectionMessage appearance="error"><Text>{error}</Text></SectionMessage>}
      {state.policies.length === 0 && (
        <SectionMessage appearance="information">
          <Text>No policies yet. Create your first succession policy below.</Text>
        </SectionMessage>
      )}
      {state.policies.map((p) => (
        <PolicyCard key={p.id} policy={p} onAction={onAction} busy={busy} />
      ))}
      <CreatePolicy onAction={onAction} busy={busy} />
      <Button appearance="subtle" isDisabled={busy} onClick={() => onAction('resetDemoData', {})}>Reset demo data</Button>
      <Heading size="small">Audit trail {state.auditValid ? '(hash chain valid ✓)' : '(CHAIN BROKEN ✗)'}</Heading>
      <DynamicTable
        head={{ cells: [
          { key: 'at', content: 'When' }, { key: 'type', content: 'Event' },
          { key: 'policy', content: 'Policy' }, { key: 'hash', content: 'Hash' },
        ] }}
        rows={state.audit.slice(0, 15).map((a, i) => ({
          key: `${a.hash}-${i}`,
          cells: [
            { key: 'at', content: new Date(a.at).toISOString().slice(0, 16).replace('T', ' ') },
            { key: 'type', content: a.type },
            { key: 'policy', content: a.policyId || '—' },
            { key: 'hash', content: a.hash },
          ],
        }))}
      />
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
