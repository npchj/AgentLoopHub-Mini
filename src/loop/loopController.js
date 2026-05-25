export async function runOneRound(api, options = {}) {
  return api.loop.runOneRound(options);
}

export function startLoop(state = {}) {
  return {
    ...state,
    status: 'LOOP_STARTED_STUB'
  };
}

export function pauseLoop(state = {}) {
  return {
    ...state,
    status: 'PAUSED'
  };
}

export function resumeLoop(state = {}) {
  return {
    ...state,
    status: 'RUNNING_STUB'
  };
}

export function stopLoop(state = {}) {
  return {
    ...state,
    status: 'STOPPED'
  };
}
