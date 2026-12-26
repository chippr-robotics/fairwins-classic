/** Never "try again" while an earlier one may still go through: that button only asks the network. */
export function registerLabel({ busy, problem, network, andSwitch = false }) {
  if (busy) return 'Waiting for confirmation…'
  if (problem?.code === 'unsettled') return !problem.canSendAgain ? 'Check again' : problem.otherKey ? 'Register anyway' : 'Send it again'
  return `Register on ${network}${andSwitch ? ' and switch' : ''}`
}
