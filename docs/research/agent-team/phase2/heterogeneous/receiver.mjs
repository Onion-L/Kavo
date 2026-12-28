import { score, scoreOne } from "./observe.mjs";

// Receive the inputs only. The scoring code and both snapshots are preinstalled.
self.onmessage = ({ data }) => {
  const whole = score(data.whole);
  const dispatch = score(data.dispatch);
  const addition = scoreOne("Q", data.addition);
  self.postMessage({ whole, dispatch, addition });
};
