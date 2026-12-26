<script lang="ts">
  const load = () => Promise.resolve({ words: "in" });
  const { words } = await load();
  const later = $derived((await load()).words);
  const pressed = async () => {
    await load();
  };
</script>

{const drawn = $derived((await load()).words)}
<button onclick={pressed} type="button">{words}{later}{drawn}</button>
