import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  BarChart,
  Box,
  Button,
  DynamicTable,
  EmptyState,
  Heading,
  Inline,
  Lozenge,
  ProgressBar,
  SectionMessage,
  Spinner,
  Stack,
  Strong,
  Text,
  xcss,
} from '@forge/react';
import { invoke, rovo, router } from '@forge/bridge';

const AGENT = { type: 'forge', agentName: 'Retro Keeper', agentKey: 'retro-keeper' };

const tile = xcss({
  backgroundColor: 'color.background.neutral',
  padding: 'space.200',
  borderRadius: 'border.radius.200',
});

async function openAgent(prompt) {
  try {
    await rovo.open({ ...AGENT, prompt });
  } catch (e) {
    console.error(e);
  }
}

const Stat = ({ label, value, hint }) => (
  <Box xcss={tile}>
    <Stack space="space.050">
      <Text size="small">{label}</Text>
      <Heading size="large">{value}</Heading>
      {hint ? <Text size="small">{hint}</Text> : null}
    </Stack>
  </Box>
);

const keptLabel = (totals) =>
  totals.keptRate === null ? '–' : `${totals.kept}/${totals.tries} (${totals.keptRate}%)`;

const openTriesTable = (openTries) => ({
  head: {
    cells: [
      { key: 'try', content: 'Try', width: 46 },
      { key: 'from', content: 'From retro', width: 18 },
      { key: 'owner', content: 'Owner', width: 18 },
      { key: 'status', content: 'Status', width: 18 },
    ],
  },
  rows: openTries.map((t) => ({
    key: t.key,
    cells: [
      {
        key: `${t.key}-try`,
        content: (
          <Button appearance="subtle" onClick={() => router.navigate(`/browse/${t.key}`)}>
            {`${t.key} · ${t.text}`}
          </Button>
        ),
      },
      { key: `${t.key}-from`, content: t.fromRetro },
      {
        key: `${t.key}-owner`,
        content: t.owner ? t.owner : <Lozenge appearance="removed">No owner</Lozenge>,
      },
      { key: `${t.key}-status`, content: <Lozenge appearance="inprogress">{t.status || 'Open'}</Lozenge> },
    ],
  })),
});

const chartData = (retros) =>
  retros.flatMap((r) => [
    { sprint: r.sprintName, count: r.kept, result: 'Kept' },
    { sprint: r.sprintName, count: r.notKept, result: 'Not kept yet' },
  ]);

const App = () => {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    invoke('getFollowThrough')
      .then((res) => (res?.ok ? setData(res) : setError(res?.error || 'Something went wrong.')))
      .catch((e) => setError(e.message));
  }, []);

  if (error) {
    return <SectionMessage appearance="error" title="Retro Keeper">{error}</SectionMessage>;
  }
  if (!data) {
    return <Spinner label="Loading Try follow-through" />;
  }

  if (!data.hasRetros) {
    return (
      <EmptyState
        header="No retros saved yet"
        description="Retro Keeper drafts your retro from this sprint's Jira data, turns the Tries into tasks, and checks them at the next retro."
        primaryAction={
          <Button appearance="primary" onClick={() => openAgent('Draft a retro for our last sprint')}>
            Draft a retro with Retro Keeper
          </Button>
        }
      />
    );
  }

  const { totals, retros, openTries, latestProblems } = data;

  return (
    <Stack space="space.300">
      <Inline spread="space-between" alignBlock="center">
        <Stack space="space.050">
          <Heading size="xlarge">Try follow-through</Heading>
          <Text>Are we doing what we decided in our retros?</Text>
        </Stack>
        <Inline space="space.100">
          <Button onClick={() => openAgent('Did we keep the Tries from our last retro?')}>
            Check last Tries
          </Button>
          <Button appearance="primary" onClick={() => openAgent('Draft a retro for our last sprint')}>
            Draft this sprint's retro
          </Button>
        </Inline>
      </Inline>

      <Inline space="space.200" shouldWrap>
        <Stat label="Tries kept" value={keptLabel(totals)} hint="Task is Done in Jira" />
        <Stat label="Open Tries" value={String(totals.open)} hint={`${totals.unowned} without an owner`} />
        <Stat label="Retros saved" value={String(totals.retros)} />
      </Inline>

      {totals.keptRate !== null ? (
        <ProgressBar
          appearance="success"
          value={totals.keptRate / 100}
          ariaLabel={`${totals.keptRate}% of Tries kept`}
        />
      ) : null}

      {totals.unowned > 0 ? (
        <SectionMessage appearance="warning" title="Tries without an owner">
          <Text>
            {totals.unowned === 1
              ? '1 open Try has no owner.'
              : `${totals.unowned} open Tries have no owner.`}{' '}
            Tries nobody owns are the ones most likely to be skipped. Ask Retro Keeper to assign them at the next retro.
          </Text>
        </SectionMessage>
      ) : null}

      <BarChart
        data={chartData(retros)}
        xAccessor="sprint"
        yAccessor="count"
        colorAccessor="result"
        colorPalette={[
          { key: 'Kept', value: '#22A06B' },
          { key: 'Not kept yet', value: '#E56910' },
        ]}
        title="Tries per retro"
        subtitle="Kept = the Try's task is Done now"
        height={280}
      />

      <Stack space="space.100">
        <Heading size="medium">Open Tries</Heading>
        <DynamicTable
          {...openTriesTable(openTries)}
          rowsPerPage={8}
          emptyView="Every Try is done. Nice."
        />
      </Stack>

      {latestProblems && latestProblems.problems.length ? (
        <Stack space="space.100">
          <Heading size="medium">{`Problems from the ${latestProblems.sprintName} retro`}</Heading>
          {latestProblems.problems.map((p, i) => (
            <Text key={`p-${i}`}>
              <Strong>{`${i + 1}. `}</Strong>
              {p}
            </Text>
          ))}
        </Stack>
      ) : null}
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
