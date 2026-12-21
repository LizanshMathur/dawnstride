'use strict';

const numberText = value => Number(value).toLocaleString('en-IN');
const dateText = day => formatDate(Date.parse(day + 'T00:00:00Z'), {
  day: 'numeric', month: 'short', year: 'numeric'
});
const confirmedRewardStates = new Set(['eligible', 'submitted', 'under_review', 'approved', 'issued']);
let selectedRewardCycle = null;
let challengeAction = false;
let challengeStale = true;
let rewardCalendarStale = false;
let rewardSelection = 0;

function calendarIsStale(calendar) {
  return challengeStale || (rewardCalendarStale && calendar?.cycle?.id === selectedRewardCycle);
}
function rewardStatus(reward, calendar) {
  if (!calendar.cycle) return 'Start a challenge';
  if (calendarIsStale(calendar) && reward.state === 'eligible') return 'Refresh to confirm eligibility';
  if (reward.requirementsMet && reward.state === 'locked') return 'Requirements met · Claims paused';
  return {
    upcoming: 'Upcoming', locked: 'Date reached · Requirements incomplete',
    eligible: 'Eligible', submitted: 'Claim submitted', under_review: 'Under review',
    approved: 'Approved', issued: 'Issued', expired: 'Expired'
  }[reward.state];
}

function displayMemberDay(day) {
  const calendar = model.challenge;
  const rewards = calendar?.rewards || [];
  const next = rewards.find(reward => reward.state === 'upcoming');
  $('#day').textContent = 'Day ' + day;
  $('#trackXP').textContent = xpFor(model.total);
  $('#streak').innerHTML = model.streak + ' <small>' + (model.streak === 1 ? 'day' : 'days') + '</small>';
  $('#xp').textContent = xpFor(model.total);
  $('#gifts').textContent = calendar
    ? rewards.filter(reward => confirmedRewardStates.has(reward.state) &&
        !(calendarIsStale(calendar) && reward.state === 'eligible')).length + ' of ' + rewards.length
    : '—';
  const phase = calendar?.cycle?.phase;
  $('#target').textContent = tour ? 'Previewing the full journey'
    : challengeStale ? 'Refresh to confirm challenge progress'
    : phase === 'scheduled' ? 'Starts ' + dateText(calendar.cycle.startDate)
    : !phase ? 'Start your personal challenge'
    : phase === 'closed' || phase === 'reconciling' ? 'Cycle complete'
    : next ? 'Next reward · ' + dateText(next.date) : 'View reward status';
  pins.forEach((pin, index) => {
    const reward = rewards[index];
    const unlocked = confirmedRewardStates.has(reward.state) && !(calendarIsStale(calendar) && reward.state === 'eligible');
    if (pin.dataset.unlocked !== String(unlocked)) {
      prize(pin.querySelector('canvas'), reward.day, unlocked);
      pin.dataset.unlocked = unlocked;
    }
    pin.setAttribute('aria-label', 'Day ' + reward.day + ' · ' + rewardTitle(reward) + ' · ' + rewardStatus(reward, calendar));
    pin.classList.toggle('earned', unlocked);
    pin.classList.toggle('next', calendar.cycle && reward.day === next?.day);
  });
}

function renderMemberRewards() {
  const calendar = model.rewardCalendar;
  $('#rewardSummary').textContent = calendar?.cycle
    ? dateText(calendar.cycle.startDate) + ' – ' + dateText(calendar.cycle.endDate)
    : 'Start a personal challenge to set your reward dates.';
  if (calendarIsStale(calendar)) $('#rewardSummary').textContent = 'Refresh to confirm your reward calendar.';
  $('#rewardAvailability').textContent = calendar?.claimsEnabled
    ? 'Claims are reviewed before rewards are issued.'
    : 'Reward claims are paused during this beta.';
  if (calendar?.cycle?.phase === 'reconciling') {
    $('#rewardAvailability').textContent += ' Late sync and photo review remain open until ' +
      istDateTime(calendar.cycle.reconcileUntil) + '.';
  }
  const picker = $('#rewardCycle');
  const cycles = model.challenge?.cycles || [];
  $('#rewardCycleLabel').hidden = cycles.length < 2;
  if (JSON.stringify(cycles) !== picker.dataset.cycles) {
    picker.dataset.cycles = JSON.stringify(cycles);
    picker.replaceChildren(...cycles.map(cycle => new Option(
      dateText(cycle.startDate) + ' – ' + dateText(cycle.endDate), cycle.id
    )));
  }
  picker.value = selectedRewardCycle || model.challenge?.latestCycleId || '';
  $('#shelf').replaceChildren();
  for (const reward of calendar?.rewards || []) {
    const card = document.createElement('button');
    card.className = 'panel reward';
    const date = reward.date ? ' · ' + dateText(reward.date) : '';
    card.innerHTML = '<canvas></canvas><small></small><strong></strong><span class="label"></span>';
    card.querySelector('small').textContent = 'Day ' + reward.day + date;
    card.querySelector('strong').textContent = rewardTitle(reward);
    card.querySelector('.label').textContent = rewardStatus(reward, calendar);
    prize(card.querySelector('canvas'), reward.day, confirmedRewardStates.has(reward.state) &&
      !(calendarIsStale(calendar) && reward.state === 'eligible'));
    card.onclick = () => openMemberReward(reward.day, calendar);
    swipeAction(card, card.onclick);
    $('#shelf').append(card);
  }
}

$('#rewardCycle').onchange = async event => {
  const cycleId = event.target.value;
  const selection = ++rewardSelection;
  try {
    const calendar = cycleId === model.challenge.latestCycleId ? model.challenge : await readChallenge(cycleId);
    if (leaving || selection !== rewardSelection) return;
    selectedRewardCycle = cycleId === model.challenge.latestCycleId ? null : cycleId;
    model.rewardCalendar = calendar;
    rewardCalendarStale = false;
    renderMemberRewards();
    refreshRewards();
  } catch {
    if (!leaving && selection === rewardSelection) {
      event.target.value = selectedRewardCycle || model.challenge?.latestCycleId || '';
      notify('Couldn’t load that reward calendar.');
    }
  }
};

function openMemberReward(day, calendar = model?.challenge) {
  const reward = calendar?.rewards.find(item => item.day === day);
  if (!reward) return;
  if (tour) stopTour();
  const cycle = calendar.cycle;
  const allowed = !calendarIsStale(calendar) && calendar.claimsEnabled && reward.state === 'eligible';
  const actions = [];
  if (allowed) actions.push(['Submit claim', async () => {
    if (challengeAction) return;
    if (calendarIsStale(calendar)) {
      notify('Refresh to confirm eligibility.');
      return;
    }
    challengeAction = true;
    const button = $('#contents .actions button');
    button.disabled = true;
    try {
      const {error} = await client.rpc('dawnstride_claim_reward', {p_cycle_id: cycle.id, p_day: day});
      if (error) throw error;
      if (dialog.open && button.isConnected) dialog.close();
      await refreshChallenge();
      if (!leaving) notify('Claim submitted');
    } catch {
      if (!leaving) notify('Couldn’t confirm the claim. Refresh to check its status.');
      button.disabled = false;
    } finally {
      challengeAction = false;
    }
  }]);
  actions.push(['View activity', () => {dialog.close();location.hash='activity'}]);
  showModal('Day '+day+' · '+rewardTitle(reward),
    '<p id="milestoneStatus"></p><p id="milestoneDate"></p><p id="milestoneSteps"></p><p id="milestonePhotos"></p>',
    rewardArt(reward), actions);
  $('#milestoneStatus').textContent = rewardStatus(reward, calendar);
  $('#milestoneDate').textContent = reward.date ? dateText(reward.date) : 'Date set when you start';
  $('#milestoneSteps').textContent = numberText(cycle?.qualifyingSteps || 0) + ' of ' +
    numberText(reward.steps) + ' verified qualifying steps';
  $('#milestonePhotos').textContent = (cycle?.approvedPhotos || 0) + ' of ' + reward.photos + ' approved photo days';
  prize($('#contents canvas'), day, confirmedRewardStates.has(reward.state) &&
    !(calendarIsStale(calendar) && reward.state === 'eligible'));
}

function istDateTime(timestamp) {
  return new Intl.DateTimeFormat('en-IN', {
    timeZone:'Asia/Kolkata',dateStyle:'medium',timeStyle:'short'
  }).format(new Date(timestamp)) + ' IST';
}
function renderChallengePanels() {
  const calendar = model?.challenge;
  const cycle = calendar?.cycle;
  const cycleStatus = $('#cycleStatus');
  const startButton = $('#startCycle');
  startButton.hidden = challengeStale || !calendar?.canStart;
  startButton.textContent = cycle ? 'Start new cycle' : 'Start challenge';
  $('#cycleFacts').hidden = !cycle;
  if (challengeStale || !calendar) {
    cycleStatus.textContent = 'Couldn’t sync challenge data. Refresh to try again.';
  } else if (calendar.canStart) {
    cycleStatus.textContent = (cycle ? 'Cycle complete. Next Day 1 is ' : 'Day 1 would be ') +
      dateText(calendar.proposedStart) + '.';
    if (cycle?.phase === 'reconciling') {
      cycleStatus.textContent += ' The last cycle reconciles until '+istDateTime(cycle.reconcileUntil)+'.';
    }
  } else {
    cycleStatus.textContent = cycle.phase === 'scheduled' ? 'Your cycle begins on ' + dateText(cycle.startDate) + '.'
      : 'Day ' + cycle.day + ' of 120';
  }
  if (cycle) {
    $('#cycleStart').textContent = dateText(cycle.startDate);
    $('#cycleEnd').textContent = dateText(cycle.endDate);
    $('#daysLeft').textContent = cycle.remainingDays;
    $('#cycleSteps').textContent = numberText(cycle.qualifyingSteps);
    $('#cyclePhotos').textContent = cycle.approvedPhotos;
  }
  const next = cycle && (calendar.rewards.find(reward => reward.state === 'upcoming') ||
    calendar.rewards.find(reward => reward.state === 'locked'));
  $('#nextMilestone').hidden = !next;
  if (next) {
    $('#nextTitle').textContent = 'Day ' + next.day + ' · ' + dateText(next.date);
    $('#stepRequirement').textContent = numberText(cycle.qualifyingSteps) + ' / ' +
      numberText(next.steps) + ' qualifying steps';
    $('#stepProgress').max = next.steps;
    $('#stepProgress').value = cycle.qualifyingSteps;
    $('#photoRequirement').textContent = cycle.approvedPhotos + ' / ' + next.photos + ' approved photo days';
    $('#photoProgress').max = next.photos;
    $('#photoProgress').value = cycle.approvedPhotos;
    $('#nextDetails').onclick = () => openMemberReward(next.day);
  }
  renderStepSummary(calendar);
}

$('#startCycle').onclick = () => {
  const start = model?.challenge?.proposedStart;
  if (challengeStale || !start) return;
  if (tour) stopTour();
  showModal('Start your 120-day challenge', '<p id="startConfirmation"></p><p id="startFeedback" role="status"></p>',
    '', [['Confirm start', async () => {
      const button = $('#contents .actions button');
      if (challengeAction) return;
      challengeAction = true;
      button.disabled = true;
      try {
        const {error} = await client.rpc('dawnstride_start_challenge', {p_start_date: start});
        if (error) throw error;
        if (dialog.open && button.isConnected) dialog.close();
        await refreshChallenge();
      } catch (error) {
        if (!leaving && button.isConnected) {
          $('#startFeedback').textContent = error.code === '22023'
            ? 'The window closed. Close this dialog to check the new start date.'
            : 'Couldn’t confirm the start. Refresh to check your cycle.';
          button.disabled = error.code === '22023';
        }
        await refreshChallenge();
      } finally {
        challengeAction = false;
      }
    }]]);
  $('#startConfirmation').textContent = 'Day 1 will be ' + dateText(start) + ' in India.';
};

const sourceLabels = {
  ios_core_motion: 'iPhone Motion & Fitness', ios_healthkit: 'Apple Health',
  android_health_connect: 'Health Connect', android_step_sensor: 'Android step sensor'
};
function renderStepSummary(calendar) {
  const daily = calendar?.daily;
  $('#dailyTotal').textContent = daily ? numberText(daily.total) : '—';
  $('#dailyQualifying').textContent = daily
    ? numberText(daily.qualifying) + ' ' + (daily.verification === 'verified' ? 'verified' : 'reported') + ' window steps'
    : 'No steps synced today';
  $('#stepArc').style.strokeDasharray = Math.min((daily?.total || 0) / 100, 100) + ' 100';
  $('#morningSteps').textContent = daily ? numberText(daily.morning) + ' steps' : '—';
  $('#nightSteps').textContent = daily ? numberText(daily.night) + ' steps' : '—';
  $('#lifetimeSteps').textContent = calendar ? numberText(calendar.lifetimeSteps) : '—';
  const source = daily ? sourceLabels[daily.source] + ' · ' + {
    verified: 'Verified', reported: 'Awaiting verification', flagged: 'Flagged for review'
  }[daily.verification] : '';
  const lastSync = calendar?.lastSync ? 'Last sync ' + istDateTime(calendar.lastSync) : '';
  $('#stepSource').textContent = [source, lastSync].filter(Boolean).join(' · ');
  renderStepWindows();
}

function renderStepWindows() {
  const windows = model?.challenge?.windows;
  const now = clockNow();
  function writeWindow(selector, start, end) {
    const element = $(selector);
    let value;
    if (challengeStale || !windows || now >= Date.parse(windows.dayEnd)) value = 'Waiting for server time';
    else if (now >= end) value = 'Closed';
    else {
      const open = now >= start;
      const millis = Math.max(0, (open ? end : start) - now);
      value = (open ? 'Closes in ' : 'Opens in ') + new Date(millis).toISOString().slice(11, 19);
    }
    if (element.textContent !== value) element.textContent = value;
  }
  writeWindow('#morningWindow', Date.parse(windows?.morningStart), Date.parse(windows?.morningEnd));
  writeWindow('#nightWindow', Date.parse(windows?.nightStart), Date.parse(windows?.dayEnd));
}
setInterval(renderStepWindows, 1000);

// Native builds supply a local Capacitor plugin. The browser only reads
// confirmed server snapshots. The native layer owns permissions and sync.
function stepAdapter() {
  const capacitor = window.Capacitor;
  const platform = capacitor?.getPlatform?.();
  if (!capacitor?.isNativePlatform?.() || !['ios','android'].includes(platform) ||
    !capacitor.isPluginAvailable?.('DawnStrideSteps')) {
    return {status: async () => ({state:'unsupported'})};
  }
  const plugin = capacitor.Plugins?.DawnStrideSteps || capacitor.registerPlugin?.('DawnStrideSteps');
  if (!plugin) return {status: async () => ({state:'unavailable'})};
  return {
    status: () => plugin.status(),
    request: () => plugin.requestPermissions(),
    async sync() {
      const capturedMember = member?.id;
      const {data, error} = await client.auth.getSession();
      const session = data?.session;
      if (error || !session?.access_token || session.user.id !== capturedMember || leaving) {
        throw new Error('Step sync requires the current session');
      }
      return plugin.sync({accessToken:session.access_token});
    }
  };
}
const stepData = stepAdapter();
let stepBusy = false;
function displayStepConnection(state) {
  $('#stepStatus').textContent = ({
    unsupported: 'This browser can display synced steps. Background step tracking requires the native app.',
    unavailable: 'Step tracking is unavailable on this device.',
    permission_needed: 'Allow access to your step data to start syncing.',
    permission_denied: 'Step access is off. You can enable it in your phone settings.',
    no_data: 'No step data is available yet. Check step access in your phone settings.',
    ready: 'Step sync is available.',
    offline: 'Offline. Step data will sync once the connection returns.',
    syncing: 'Syncing step totals…',
    error: 'Couldn’t sync steps. Try again.'
  })[state] || 'Step sync is unavailable.';
  const button = $('#syncSteps');
  button.hidden = !stepData.sync || ['unavailable','unsupported'].includes(state);
  button.disabled = stepBusy;
  button.textContent = ['permission_needed','permission_denied'].includes(state) ? 'Review step access' : 'Sync steps';
  button.onclick = async () => {
    if (stepBusy || leaving) return;
    stepBusy = true;
    displayStepConnection('syncing');
    let outcome = 'error';
    try {
      let status = await stepData.status();
      if (['permission_needed','permission_denied'].includes(status.state)) status = await stepData.request();
      if (['ready','offline','no_data'].includes(status.state)) status = await stepData.sync();
      outcome = status.state;
      if (outcome === 'ready') await refreshChallenge();
    } catch {
      outcome = navigator.onLine ? 'error' : 'offline';
    } finally {
      stepBusy = false;
      if (!leaving) displayStepConnection(outcome);
    }
  };
}
function initializeStepTracking() {
  void stepData.status().then(({state}) => displayStepConnection(state))
    .catch(() => displayStepConnection('error'));
}
