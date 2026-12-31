/* What an answer from Party Line's game may say, for the switchboard (play.js) and the walk-in office (floor.js).
   An answer from here reaches a session as a message, not as words typed in its own window, and a quick yes must
   not pass for more than it is. So the two answers that let a session go on say how far they reach. */
(function () {
  'use strict';
  const REACH = ' (From the switchboard: this counts for ordinary work. For deleting, money, keys, access or anything public, ask me in your own window.)';
  const JOB = ' (From the job board: this gives you the work, not a yes to everything in it. For deleting, money, keys, access or anything public, ask me in your own window.)';
  // Said this way, the wall knows which job is finished.
  const named = (j, who) => j.id ? ` When it is finished, ${who} with party-line checkin "done: ${j.id}, <what came out>".` : '';
  const names = l => l.length < 3 ? l.join(' and ') : l.slice(0, -1).join(', ') + ' and ' + l[l.length - 1];
  window.partyRules = {
    /** Somebody is sent to look at a machine. Looking is not repairing. */
    lookAt: names_ => `On the status page ${names(names_)} ${names_.length === 1 ? 'shows' : 'show'} as down. Please have a look: first only read, find out whether it is really down and why, and tell me what you would do.` + JOB,
    /** The invitation to a meeting: who is in it, who leads, and how they keep out of each other's way. */
    meeting: (topic, people, job) => `A meeting about ${job ? job.id + ': ' : ''}${topic}. In it: ${names(people)}. ${people[0]} leads: split the work so that no two of you do the same thing, and say on the board who does what (party-line checkin). Write to each other directly. ${people[0]} tells me what came out.${job && job.say ? ' About the job: ' + job.say : ''}${job ? named(job, people[0] + ' says it') : ''}` + JOB,

    // "Yes, go ahead" is an answer to "Should I …?", not to "Does it work?". And whoever asked several things, or asked
    // a while ago, hears which question is meant.
    answers: said => {
      const all = String(said || '').replace(/[*`#]+/g, '').replace(/([.!?]["'”’)\]]*)\s+/g, '$1\n').split('\n').map(x => x.trim()).filter(x => /\?["'”’)\]]*$/.test(x)), q = all[all.length - 1] || '';
      const may = !q || /\b(should|shall|may|can|could) (i|we)\b|\bwant me to\b|\blike me to\b|\b(ok|okay|fine|all right|ready|good) (to|if|for me)\b|\bmind if\b|\bgo ahead\b/i.test(q);
      const to = q ? ` (To your question “${q.length > 200 ? '…' + q.slice(-199).trim() : q}”)` : '';
      return [['Yes', (may ? 'Yes, go ahead.' : 'Yes.') + to + REACH], ['No', (may ? 'No, hold off.' : 'No.') + to], ['You decide', 'Use your best judgment.' + to + REACH], ['Tell me more', 'Tell me more before I answer.' + to]];
    },
    reach: 'Counts for ordinary work. Deleting, money, keys, access or anything public: ',
    // A job handed over is work, not a yes to everything in it.
    handOver: j => (j.say || `Please take on ${j.id}: ${j.title}${j.app ? ' (' + j.app + ')' : ''}. If you are in the middle of something else, finish that first.`) + named(j, 'say it') + JOB,

    // What hangs on the wall of things handed out (game.py, errands): how far one is, in words.
    errand: e => ({ desk: 'not read yet', works: 'at work', waits: 'waits for you', back: e.said ? 'reported back' : 'has stopped', left: 'has left', failed: 'did not arrive', done: 'finished' })[e.state],
    howFar: e => `How far are you with ${e.job || '“' + e.title + '”'}? In a few sentences: what is done, what is still open, and does anything wait for me?`,
    before: e => ` (Before you, ${e.who[0].label} had this, and said last: “${e.said.text.replace(/\s+/g, ' ').slice(0, 500)}”)`,
    takeBack: e => `Please leave ${e.job || '“' + e.title + '”'}: I give it to somebody else. Stop where it is clean, change nothing more for it, and tell me in a few words what is done and what is half done.`,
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
