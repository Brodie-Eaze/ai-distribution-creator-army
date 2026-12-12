import { router, useLocalSearchParams } from 'expo-router';
import { useAction, useApi } from '../lib/hooks';
import { useSession } from '../lib/session';
import type { CampaignDetail } from '../lib/types';
import { Button, colors, LoadError, Markdown, Row, Screen, Section, Skeleton, space, T } from '../ui';

export default function CampaignRules() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const campaign = useApi<CampaignDetail>('/campaigns/' + id);
  const { api } = useSession();
  const act = useAction();
  const d = campaign.data;
  return <Screen sheet title="Rules" edges={['bottom']}>
    <LoadError error={campaign.error} updatedAt={campaign.updatedAt} onRetry={campaign.reload} />
    {d ? <>
      <Markdown text={d.brief_markdown.replace(/^##?\s.*\n+/, '')} />
      <Section>{d.terms.filter(t=>!/%|\b(gross|fees?|net)\b/i.test(t.label+" "+t.value)).map((t, i) => <Row first={!i} key={t.label} title={t.value} subtitle={t.label} />)}</Section>
      {d.can_leave && <Button style={{ marginTop: space.md }} label="Leave campaign" busy={act.busy} onPress={async () => {
        const updated = await act.run(() => api.post<CampaignDetail>('/campaigns/' + id + '/leave'));
        if (updated) { campaign.replace(updated); router.back(); }
      }} />}
      {!!act.error && <T color={colors.danger}>{act.error.message}</T>}
    </> : <Skeleton lines={4} />}
  </Screen>;
}
