<script lang="ts">
  // Koppelen. Met een link uit de QR-code in de browser: eerst op het beginscherm zetten, want op
  // een iPhone ziet de app op het beginscherm niet wat Safari bewaarde. Op het beginscherm: de
  // link plakken (de app kreeg hem niet altijd mee).
  let {
    standalone,
    hasLink,
    busy,
    problem,
    onpaste,
    onclaim,
  }: {
    standalone: boolean;
    hasLink: boolean;
    busy: boolean;
    problem: string | null;
    onpaste: (text: string) => void;
    onclaim: () => void;
  } = $props();

  let link = $state("");
  let copied = $state(false);
  const iphone = /iPhone|iPad|iPod/.test(navigator.userAgent);

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(location.href);
      copied = true;
    } catch {
      copied = false;
    }
  }
</script>

<main class="pair">
  <img class="logo" src="icon-256.png" alt="" width="64" height="64" />
  <h1>Onefold op je gsm</h1>

  {#if hasLink && !standalone}
    <p class="lead">Zet deze pagina eerst op je beginscherm. Daar koppel je ze.</p>
    <ol class="steps">
      {#if iphone}
        <li>Tik onderaan op <strong>Deel</strong>.</li>
        <li>Kies <strong>Zet op beginscherm</strong>.</li>
      {:else}
        <li>Open het menu van je browser (de drie puntjes).</li>
        <li>Kies <strong>App installeren</strong> of <strong>Toevoegen aan startscherm</strong>.</li>
      {/if}
      <li>Open Onefold vanaf je beginscherm.</li>
    </ol>
    <p class="small">Vraagt de app daar om een koppellink? Kopieer hem hier en plak hem daar.</p>
    <button class="btn wide" onclick={copyLink}>{copied ? "Gekopieerd" : "Kopieer koppellink"}</button>
    <button class="text-btn" disabled={busy} onclick={onclaim}>Toch hier in de browser koppelen</button>
  {:else}
    <ol class="steps">
      <li>Open Onefold op je pc.</li>
      <li>Ga naar <strong>Instellingen</strong>, <strong>Algemeen</strong>, <strong>Onefold op je gsm</strong>.</li>
      <li>Scan de QR-code met je camera, of plak de koppellink hieronder.</li>
    </ol>
    <form
      onsubmit={(event) => {
        event.preventDefault();
        onpaste(link);
      }}
    >
      <label class="field">
        <span>Koppellink</span>
        <input class="input" type="url" bind:value={link} placeholder="https://onefold.zschaeken.com/gsm/#k=..." autocomplete="off" />
      </label>
      <button class="btn primary wide" type="submit" disabled={busy || !link.trim()}>{busy ? "Bezig met koppelen" : "Koppelen"}</button>
    </form>
  {/if}

  {#if problem}<p class="problem" role="alert">{problem}</p>{/if}

  <p class="privacy">
    Wat je hier typt, gaat versleuteld via onze server naar je pc. De server kan het niet lezen. Er is geen account en geen wachtwoord.
  </p>
</main>

<style>
  .pair {
    display: flex;
    flex-direction: column;
    gap: 14px;
    min-height: 100dvh;
    box-sizing: border-box;
    padding: calc(env(safe-area-inset-top) + 40px) 22px 28px;
  }

  .logo {
    border-radius: 15px;
  }

  h1 {
    margin: 0;
    font-size: 28px;
    font-weight: 750;
    letter-spacing: -0.02em;
  }

  .lead {
    margin: 0;
    font-size: 17px;
    line-height: 1.4;
  }

  .steps {
    display: flex;
    flex-direction: column;
    gap: 10px;
    margin: 0;
    padding: 14px 16px 14px 34px;
    border-radius: 14px;
    background: var(--bg-card);
    font-size: 16px;
    line-height: 1.4;
  }

  form {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .field {
    display: flex;
    flex-direction: column;
    gap: 6px;
    color: var(--label-2);
    font-size: 14px;
  }

  .field .input {
    height: 46px;
    font-size: 16px;
  }

  .wide {
    height: 48px;
    font-size: 17px;
  }

  .text-btn {
    border: 0;
    background: none;
    color: var(--accent-text);
    font-size: 15px;
  }

  .small,
  .privacy {
    margin: 0;
    color: var(--label-2);
    font-size: 14px;
    line-height: 1.45;
  }

  .privacy {
    margin-top: auto;
  }

  .problem {
    margin: 0;
    color: var(--status-failed);
    font-size: 15px;
    line-height: 1.4;
  }
</style>
