// Test mod for mod API 1.3 that fails to load: its content.json registers one of everything,
// then this recipe names an ingredient that does not exist, so none of it may stay.
export default function (api) {
  api.recipes.add({ output: 'api13_broken:thing', pattern: ['Q'], key: { Q: 'nope' } });
}
