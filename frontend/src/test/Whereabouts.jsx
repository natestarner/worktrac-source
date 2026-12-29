import { useLocation } from 'react-router-dom';

// Where a tap went, and what it carried.
export default function Whereabouts() {
  const { pathname, state } = useLocation();
  return <output data-testid="whereabouts">{JSON.stringify({ pathname, state })}</output>;
}
