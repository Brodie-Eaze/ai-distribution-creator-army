import { Redirect } from 'expo-router';
import SignIn from './sign-in';
import { useSession } from '../lib/session';

export default function Index() {
  const { signedIn } = useSession();
  return signedIn ? <Redirect href="/home" /> : <SignIn />;
}
