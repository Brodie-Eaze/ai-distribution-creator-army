import { ContentList } from '../(tabs)/post';

// Opened from inside another tab: the same list, one level deeper, so the tab underneath never changes.
export default function Kit() {
  return <ContentList />;
}
