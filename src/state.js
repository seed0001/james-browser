// What the dashboard shows about him right now, set by the parts that know it.
export const state = {
  startedAt: Date.now(),
  discord: null,       // his Discord tag once online
  call: null,          // voice channel name he's in
  discordProblem: '',  // why he isn't on Discord, when he isn't
  saying: '',          // the answer being written, as far as it has got
  thinking: false,     // writing an answer right now
};
