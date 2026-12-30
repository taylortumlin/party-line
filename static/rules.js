/* What an answer from Party Line's game may say, for the switchboard (play.js) and the walk-in office (floor.js).
   An answer from here reaches a session as a message, not as words typed in its own window, and a quick yes must
   not pass for more than it is. So the two answers that let a session go on say how far they reach. */
(function () {
  'use strict';
  const REACH = ' (From the switchboard: this counts for ordinary work. For deleting, money, keys, access or anything public, ask me in your own window.)';
  const JOB = ' (From the job board: this gives you the work, not a yes to everything in it. For deleting, money, keys, access or anything public, ask me in your own window.)';
  const names = l => l.length < 3 ? l.join(' and ') : l.slice(0, -1).join(', ') + ' and ' + l[l.length - 1];
  window.partyRules = {
    /** Somebody is sent to look at a machine. Looking is not repairing. */
    lookAt: names_ => `On the status page ${names(names_)} ${names_.length === 1 ? 'shows' : 'show'} as down. Please have a look: first only read, find out whether it is really down and why, and tell me what you would do.` + JOB,
    /** The invitation to a meeting: who is in it, who leads, and how they keep out of each other's way. */
    meeting: (topic, people, job) => `A meeting about ${job ? job.id + ': ' : ''}${topic}. In it: ${names(people)}. ${people[0]} leads: split the work so that no two of you do the same thing, and say on the board who does what (party-line checkin). Write to each other directly. ${people[0]} tells me what came out.${job && job.say ? ' About the job: ' + job.say : ''}` + JOB,

    answers: [['Yes', 'Yes, go ahead.' + REACH], ['No', 'No, hold off.'], ['You decide', 'Use your best judgment.' + REACH], ['Tell me more', 'Tell me more before I answer.']],
    reach: 'Counts for ordinary work. Deleting, money, keys, access or anything public: ',
    // A job handed over is work, not a yes to everything in it.
    handOver: j => (j.say || `Please take on ${j.id}: ${j.title}${j.app ? ' (' + j.app + ')' : ''}. If you are in the middle of something else, finish that first.`) + JOB,
  };
  // Inside another app's page a button that sends works only while the browser itself says that nothing covers it.
  // Browsers that can't tell (Safari) don't ask.
  let seen = null, seeing = null;
  window.partyRules.watch = node => {
    if (seeing) seeing.disconnect();
    seeing = seen = null;
    if (window.parent === window || !window.IntersectionObserverEntry || !('isVisible' in IntersectionObserverEntry.prototype)) return;
    seen = false;
    seeing = new IntersectionObserver(es => { seen = es[es.length - 1].isVisible; }, { threshold: [0, 0.5, 1], trackVisibility: true, delay: 100 });
    seeing.observe(node);
  };
  window.partyRules.covered = () => seen === false;
})();
