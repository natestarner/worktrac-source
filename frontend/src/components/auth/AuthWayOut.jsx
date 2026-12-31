import { Link } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';

// The way on from an emailed link that can't be used: every page has one (docs/brand/standard.md, "Dead
// ends"). A plain link to where the app starts, so it needs no request and no connection.
export default function AuthWayOut() {
  const { status } = useAuth();
  const signedIn = status === 'authenticated';
  return (
    <Link to={signedIn ? '/app/log' : '/login'} className="btn btn-primary btn-lg btn-full pressable">
      {signedIn ? 'Open Huddle' : 'Go to sign in'}
    </Link>
  );
}
