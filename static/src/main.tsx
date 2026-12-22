import { createRoot } from 'react-dom/client';
import { host } from './client.ts';
import type { Host } from './client.ts';
import { Frame, Problem, Skeleton } from './ui.tsx';
import { Issue } from './issue.tsx';
import { Board } from './board.tsx';
import { Home } from './home.tsx';
import { Admin } from './admin.tsx';
import './style.css';

function App({ selection }: { selection: Host }) {
  return <Frame host={selection}>{selection.surface === 'home' ? <Home host={selection} /> :
    selection.surface === 'admin' ? <Admin host={selection} /> :
    selection.surface === 'board' || selection.surface === 'widget' ? <Board host={selection} /> : <Issue host={selection} />}</Frame>;
}
const root = createRoot(document.getElementById('root')!);
root.render(<Skeleton />);
function start() {
  void host().then(selection => root.render(<App selection={selection} />),
    error => root.render(<Problem error={error as Error} retry={start} />));
}
start();
