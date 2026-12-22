import { visualisations } from './visualisations';

const list = document.querySelector<HTMLUListElement>('#vis-list')!;

for (const vis of visualisations) {
  const item = document.createElement('li');
  const link = document.createElement('a');
  link.href = `./${vis.slug}/`;
  link.className = 'vis-card';

  const title = document.createElement('h2');
  title.textContent = vis.title;
  const description = document.createElement('p');
  description.textContent = vis.description;

  link.append(title, description);
  item.append(link);
  list.append(item);
}
