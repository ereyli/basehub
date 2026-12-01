export function arcadeJoinMessage(invite, accessKey, wallet, timestamp, open = false) {
  return ['BaseHub Friend Duel', 'Join as the guest. This signature authorizes no payment.', `${open ? 'Open room' : 'Room'}: ${invite}`, `Access key: ${accessKey}`, `Wallet: ${wallet}`, `Requested at: ${timestamp}`].join('\n')
}
