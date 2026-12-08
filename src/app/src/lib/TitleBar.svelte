<script lang="ts">
  import { getCurrentWindow } from "@tauri-apps/api/window";
  import { onMount } from "svelte";

  // Eigen titelbalk op Windows: de gewone balk van Windows kan geen acrylic tonen.
  // Slepen en dubbelklikken (maximaliseren) regelt Tauri via data-tauri-drag-region.
  const appWindow = getCurrentWindow();
  let maximized = $state(false);

  onMount(() => {
    const update = async () => (maximized = await appWindow.isMaximized());
    update();
    // Het knopje moet wisselen tussen "maximaliseren" en "terugzetten", ook na een
    // dubbelklik op de balk of Windows-toets + pijl.
    const stop = appWindow.onResized(update);
    return () => {
      stop.then((unlisten) => unlisten());
    };
  });
</script>

<!-- Geen naam in de balk: het logo en de naam staan al groot bovenaan de zijbalk. -->
<header class="titlebar" data-tauri-drag-region>
  <div class="buttons">
    <button aria-label="Minimaliseren" onclick={() => appWindow.minimize()}>&#xE921;</button>
    <button aria-label={maximized ? "Vorige grootte" : "Maximaliseren"} onclick={() => appWindow.toggleMaximize()}>
      {maximized ? "" : ""}
    </button>
    <button class="close" aria-label="Sluiten" onclick={() => appWindow.close()}>&#xE8BB;</button>
  </div>
</header>

<style>
  .titlebar {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    height: 32px;
    flex-shrink: 0;
    background: var(--bg-titlebar);
    user-select: none;
  }

  .buttons {
    display: flex;
    height: 100%;
  }

  /* Zelfde maten en tekens als de knoppen van Windows 11 zelf (Segoe Fluent Icons),
     met Segoe MDL2 Assets als terugval op Windows 10. */
  .buttons button {
    width: 46px;
    height: 100%;
    border: none;
    border-radius: 0;
    background: transparent;
    color: var(--label);
    font-family: "Segoe Fluent Icons", "Segoe MDL2 Assets";
    font-size: 10px;
  }

  .buttons button:hover {
    background: rgb(0 0 0 / 0.06);
  }

  .buttons button:active {
    background: rgb(0 0 0 / 0.1);
  }

  .buttons .close:hover {
    background: #c42b1c;
    color: #fff;
  }
</style>
