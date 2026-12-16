import { PostList } from '../(tabs)/upload';

// Opened from inside another tab: the same list, one level deeper, so the tab underneath never changes.
export default function YourPosts() {
  return <PostList />;
}
