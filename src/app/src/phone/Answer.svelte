<script lang="ts">
  import type { Answer } from "../lib/phone/answer.ts";

  // Het antwoord op een vraag, onder het invoerveld. Het komt helemaal van de gsm zelf: uit de
  // kopie van je agenda. `age` zegt van wanneer die kopie is, want de pc stuurt alleen als hij aan staat.
  let { answer, age, old }: { answer: Answer; age: string; old: boolean } = $props();
</script>

<section class="answer" aria-live="polite">
  <p class="title">{answer.title}</p>
  <p class="lead">{answer.lead}</p>

  {#each answer.days as day (day.date)}
    <div class="day">
      {#if !answer.oneDay}
        <p class="label">{day.label}</p>
      {/if}
      <ul>
        {#each day.items as item (item.key)}
          <li class:off={item.off} class:deadline={item.deadline}>
            <span class="time">{item.time}</span>
            <span class="what">
              <strong>{item.title}</strong>
              {#if item.sub}<span class="sub">{item.sub}</span>{/if}
            </span>
          </li>
        {/each}
      </ul>
    </div>
  {/each}

  {#if answer.note}
    <p class="note">{answer.note}</p>
  {/if}
  <p class="age" class:old>{age}</p>
</section>

<style>
  .answer {
    width: 100%;
    box-sizing: border-box;
    margin-top: 16px;
    padding: 16px 18px 14px;
    border: 1px solid var(--separator);
    border-radius: 20px;
    background: var(--bg-card);
    text-align: left;
  }

  .title {
    margin: 0;
    color: var(--accent-text);
    font-size: 13px;
    font-weight: 650;
  }

  .lead {
    margin: 2px 0 0;
    font-size: 19px;
    font-weight: 700;
    line-height: 1.3;
    letter-spacing: -0.01em;
  }

  .day {
    margin-top: 12px;
  }

  .label {
    margin: 0 0 4px;
    color: var(--label-2);
    font-size: 13px;
    font-weight: 600;
  }

  ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }

  li {
    display: grid;
    grid-template-columns: 92px 1fr;
    gap: 10px;
    padding: 8px 0;
    border-top: 1px solid var(--separator);
  }

  li:first-child {
    border-top: 0;
  }

  .time {
    color: var(--label-2);
    font-size: 14px;
    font-variant-numeric: tabular-nums;
  }

  li.deadline .time {
    color: var(--accent-text);
    font-weight: 600;
  }

  .what {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }

  strong {
    font-size: 15px;
    font-weight: 600;
    overflow-wrap: anywhere;
  }

  .sub {
    color: var(--label-2);
    font-size: 13px;
  }

  li.off strong {
    color: var(--label-3);
    text-decoration: line-through;
  }

  .note,
  .age {
    margin: 10px 0 0;
    color: var(--label-2);
    font-size: 13px;
  }

  .age {
    color: var(--label-3);
  }

  .age.old {
    color: var(--status-failed);
  }
</style>
