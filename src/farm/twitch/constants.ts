// Constantes do Twitch copiadas do TCPMv2 (constants.py). O usuário quer comportamento idêntico: mesmo client-id (TV), mesmos headers.
export const CLIENT_ID_TV = 'ue6666qo983tsx6so1t0vnawi233wa'
export const UA_TV = 'Mozilla/5.0 (Linux; Android 7.1; Smart Box C1) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/108.0.0.0 Safari/537.36'
export const UA_CHROME_WIN = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/108.0.0.0 Safari/537.36'
export const UA_FIREFOX_LINUX = 'Mozilla/5.0 (X11; Linux x86_64; rv:85.0) Gecko/20100101 Firefox/85.0'
export const CLIENT_VERSION_PADRAO = 'ef928475-9403-42f2-8a34-55784bd08e16'
export const URL_SITE = 'https://www.twitch.tv'
export const GQL_URL = 'https://gql.twitch.tv/gql'
export const PUBSUB_URL = 'wss://pubsub-edge.twitch.tv/v1'
export const SCOPES = 'channel_read chat:read user_blocks_edit user_blocks_read user_follows_edit user_read'

const op = (operationName: string, sha256Hash: string) => ({ operationName, sha256Hash })

export const OPS = {
  WithIsStreamLiveQuery: op('WithIsStreamLiveQuery', '04e46329a6786ff3a81c01c50bfa5d725902507a0deb83b0edbf7abe7a3716ea'),
  PlaybackAccessToken: op('PlaybackAccessToken', 'ed230aa1e33e07eebb8928504583da78a5173989fadfb1ac94be06a04f3cdbe9'),
  VideoPlayerStreamInfoOverlayChannel: op('VideoPlayerStreamInfoOverlayChannel', '198492e0857f6aedead9665c81c5a06d67b25b58034649687124083ff288597d'),
  ClaimCommunityPoints: op('ClaimCommunityPoints', '46aaeebe02c99afdf4fc97c7c0cba964124bf6b0af229395f1f6d1feed05b3d0'),
  ChannelPointsContext: op('ChannelPointsContext', '7fe050e3761eb2cf258d70ee1a21cbd76fa8cf3d7e7b12fc437e7029d446b5e3'),
  JoinRaid: op('JoinRaid', 'c6a332a86d1087fbbb1a8623aa01bd1313d2386e7c63be60fdb2d1901f01a4ae'),
  GetIDFromLogin: op('GetIDFromLogin', '94e82a7b1e3c21e186daa73ee2afc4b8f23bade1fbbff6fe8ac133f50a2f58ca'),
  // Não vem do TCPMv2: validado pelo diagnóstico da Task 16.
  RedeemCustomReward: op('RedeemCustomReward', 'd56249a7adb4978898ea3412e196688d4ac3cea1c0c2dfd65561d229ea5dcc42')
} as const
