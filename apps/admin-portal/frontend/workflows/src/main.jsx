import { createRoot } from 'react-dom/client';
import { List } from './List.jsx';
import { Builder } from './Builder.jsx';

const el = document.getElementById('wf-root');
if (el) {
  if (el.dataset.id) document.body.classList.add('wf-full');
  createRoot(el).render(el.dataset.id ? <Builder id={el.dataset.id} /> : <List />);
}
