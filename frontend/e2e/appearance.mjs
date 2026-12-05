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
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    for(const animation of transitions()){
      const timing=animation.effect?.getComputedTiming();
      if(!animation.effect||!Number.isFinite(timing.endTime)||animation.playbackRate===0)
        throw new Error('CSS transition cannot reach a finite resting state: '+JSON.stringify(describeTransition(animation)));
      try{animation.finish();}catch(error){
        throw new Error('Could not finish CSS transition: '+JSON.stringify(describeTransition(animation))+'; '+String(error));
      }
    }
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    const remaining=transitions().filter(animation=>animation.pending||!['finished','idle'].includes(animation.playState));
    if(remaining.length)throw new Error('CSS transitions remain unsettled after finishing: '+JSON.stringify({count:remaining.length,transitions:remaining.map(describeTransition)}));
  });
}
