import { useApi } from '../lib/hooks';
import { LoadError, Markdown, Screen, Skeleton } from '../ui';

export default function Disclosure() {
  const d = useApi<{ markdown: string }>('/content/disclosure');
  return (
    <Screen edges={[]}>
      <LoadError error={d.error} updatedAt={d.updatedAt} onRetry={d.reload} />
      {d.data ? <Markdown text={d.data.markdown} /> : <Skeleton lines={8} />}
    </Screen>
  );
}
