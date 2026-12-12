// shared: reveal on scroll, play videos only while visible
{const reduce=matchMedia('(prefers-reduced-motion: reduce)').matches;
const io=new IntersectionObserver(es=>es.forEach(e=>{if(e.isIntersecting){e.target.classList.add('in');io.unobserve(e.target)}}),{threshold:0,rootMargin:'0px 0px 8% 0px'});
document.querySelectorAll('.rv').forEach(el=>io.observe(el));
const vio=new IntersectionObserver(es=>es.forEach(e=>{const v=e.target;if(e.isIntersecting&&!reduce){v.preload='auto';v.play().catch(()=>{})}else v.pause()}),{threshold:.05});
window.watchVideos=root=>(root||document).querySelectorAll('video[data-auto]').forEach(v=>vio.observe(v));
watchVideos();}
