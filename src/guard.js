export function checkApply(proposal, request) {
  if (request.agreed !== true) {
    return { ok: false, error: "They have not agreed to this change." };
  }
  if (request.action === "delete") {
    if (!request.event_id && !request.title) {
      return { ok: false, error: "Name the event before deleting it." };
    }
    return { ok: true };
  }
  if (!proposal) {
    return { ok: false, error: "Propose the slot before writing it." };
  }
  if (proposal.action !== request.action) {
    return { ok: false, error: "That is not the change just proposed." };
  }
  if (proposal.start !== request.start || proposal.end !== request.end) {
    return { ok: false, error: "Those hours are not the slot just proposed." };
  }
  if (request.event_id && proposal.event_id && request.event_id !== proposal.event_id) {
    return { ok: false, error: "That is not the event just proposed." };
  }
  return { ok: true };
}

export function shouldFire(nowHm, at, lastKey, todayKey) {
  return Boolean(at) && nowHm === at && lastKey !== todayKey;
}
