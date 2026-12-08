// Static measurements match reduced-motion screenshots with animations:'disabled'.
// Finite-transition failures remain visible instead of being skipped.
export async function settleAppearance(page){
  await page.evaluate(async()=>{
    if(!matchMedia('(prefers-reduced-motion: reduce)').matches)
      throw new Error('The resting-state appearance matrix requires reduced-motion emulation');
    if(typeof CSSTransition==='undefined')
      throw new Error('This engine does not expose CSS transitions for resting-state verification');
    const transitions=()=>document.getAnimations().filter(animation=>animation instanceof CSSTransition);
    const describeTransition=animation=>{
      const timing=animation.effect?.getComputedTiming(),target=animation.effect?.target;
      return {property:animation.transitionProperty,playState:animation.playState,pending:animation.pending,
        currentTime:animation.currentTime==null?null:String(animation.currentTime),playbackRate:animation.playbackRate,
        endTime:Number.isFinite(timing?.endTime)?timing.endTime:String(timing?.endTime),
        target:target instanceof Element?{tag:target.tagName,id:target.id,classes:target.getAttribute('class')}:String(target)};
    };
    const synchronizeAnimations=()=>{
      // Playwright uses this empty-rule style flush to synchronize WebKit animations.
      const style=document.createElement('style');style.textContent='body {}';
      document.head.appendChild(style);
      document.documentElement.getBoundingClientRect();
      style.remove();
    };
    const liveTransitions=()=>transitions().filter(animation=>animation.pending||!['finished','idle'].includes(animation.playState));
    const started=performance.now(),history=[];
    let remaining=[],pass=0,phase='drain',paintConfirmed=false;
    // getAnimations processes pending style changes. Finish/flush/re-enumerate
    // inherited-colour cascades before spending frames on the final confirmation.
    // This retains Playwright's WebKit flush and real rendering/event boundaries.
    while(pass<20&&performance.now()-started<2000){
      pass++;
      phase='drain';paintConfirmed=false;
      // Later passes already follow the previous post-finish or post-paint flush.
      if(pass===1)synchronizeAnimations();
      const current=transitions();
      for(const animation of current){
        const timing=animation.effect?.getComputedTiming();
        if(!animation.effect||!Number.isFinite(timing.endTime)||animation.playbackRate===0)
          throw new Error('CSS transition cannot reach a finite resting state: '+JSON.stringify({pass,...describeTransition(animation)}));
        try{animation.finish();}catch(error){
          throw new Error('Could not finish CSS transition: '+JSON.stringify({pass,...describeTransition(animation)})+'; '+String(error));
        }
      }
      synchronizeAnimations();
      remaining=liveTransitions();
      const beforePaint=remaining.length;
      if(!remaining.length){
        phase='paint confirmation';
        await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
        paintConfirmed=true;
        synchronizeAnimations();
        remaining=liveTransitions();
      }
      const elapsedMs=performance.now()-started;
      history.push({pass,finished:current.length,beforePaint,remaining:remaining.length,phase,paintConfirmed,elapsedMs:Math.round(elapsedMs)});
      // The budget gates another drain pass; like the original helper, an entered
      // pass completes its two real frames and accepts only a quiet final recheck.
      if(paintConfirmed&&!remaining.length)return;
    }
    const reason=pass>=20?'pass limit exhausted':'time budget exhausted';
    throw new Error('CSS transitions did not stabilize within 20 passes or 2000ms: '+JSON.stringify({
      reason,phase,paintConfirmed,passes:pass,elapsedMs:Math.round(performance.now()-started),history,count:remaining.length,transitions:remaining.map(describeTransition)
    }));
  });
}
