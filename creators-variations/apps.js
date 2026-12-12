// Phone screen overlays drawn to read like TikTok and Instagram Reels. Sized off --pw (phone width).
{
const P={
 heart:'<path d="M12 21s-7.6-4.7-9.6-9.3C1.1 8.5 3.1 5 6.6 5c2 0 3.4 1.1 4.4 2.5h2C14 6.1 15.4 5 17.4 5c3.5 0 5.5 3.5 4.2 6.7C19.6 16.3 12 21 12 21z"/>',
 bubble:'<path d="M12 3C6.5 3 2 6.9 2 11.7c0 2.6 1.3 4.9 3.4 6.5L5 22l4.4-2.2c.8.2 1.7.3 2.6.3 5.5 0 10-3.9 10-8.7S17.5 3 12 3z"/>',
 mark:'<path d="M6 3h12v19l-6-4.6L6 22z"/>',
 share:'<path d="M14 4l8 7.6-8 7.5v-4.7C8.5 14.4 5 16.1 2 20c.8-6.1 4.3-10.6 12-11.4z"/>',
 home:'<path d="M3 11l9-8 9 8v10h-6v-6H9v6H3z"/>',
 friends:'<circle cx="9" cy="8" r="4"/><path d="M1 21c0-4.4 3.6-7 8-7s8 2.6 8 7z"/><circle cx="17.5" cy="9" r="3"/>',
 inbox:'<path d="M3 5h18v14H3z"/><path d="M3 13h5l1.5 2.5h5L16 13h5" fill="none" stroke="#000" stroke-width="1.6"/>',
 user:'<circle cx="12" cy="8" r="4.5"/><path d="M3 22c0-5 4-8 9-8s9 3 9 8z"/>',
 igHeart:'<path d="M12 20.5s-7.6-4.6-9.5-9.1C1.2 8.3 3.2 4.8 6.6 4.8c2.1 0 3.6 1.2 5.4 3.3 1.8-2.1 3.3-3.3 5.4-3.3 3.4 0 5.4 3.5 4.1 6.6-1.9 4.5-9.5 9.1-9.5 9.1z" fill="none" stroke="#fff" stroke-width="1.9" stroke-linejoin="round"/>',
 igBubble:'<path d="M20.7 16.6A9 9 0 1 0 17 20.3L21.5 21.5z" fill="none" stroke="#fff" stroke-width="1.9" stroke-linejoin="round"/>',
 igSend:'<path d="M22 3L10 10.3M22 3l-7 18.5-4.2-9.2L2 8.6z" fill="none" stroke="#fff" stroke-width="1.9" stroke-linejoin="round"/>',
 dots:'<circle cx="5" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="19" cy="12" r="1.8"/>',
 cam:'<path d="M3 8h3.5l1.8-2.7h7.4L17.5 8H21v12H3z" fill="none" stroke="#fff" stroke-width="1.9" stroke-linejoin="round"/><circle cx="12" cy="13.6" r="3.6" fill="none" stroke="#fff" stroke-width="1.9"/>',
 igHome:'<path d="M3.5 10.5L12 3l8.5 7.5V21h-6v-6h-5v6h-6z" fill="none" stroke="#fff" stroke-width="1.9" stroke-linejoin="round"/>',
 igSearch:'<circle cx="10.5" cy="10.5" r="7" fill="none" stroke="#fff" stroke-width="1.9"/><path d="M15.7 15.7L21 21" stroke="#fff" stroke-width="1.9" stroke-linecap="round"/>',
 igAdd:'<rect x="3" y="3" width="18" height="18" rx="5" fill="none" stroke="#fff" stroke-width="1.9"/><path d="M12 7.5v9M7.5 12h9" stroke="#fff" stroke-width="1.9" stroke-linecap="round"/>',
 igReels:'<rect x="3" y="3" width="18" height="18" rx="5"/><path d="M10 9.2v5.6l4.8-2.8z" fill="#000"/>'
};
const g=(k,cls='')=>`<svg class="${cls}" viewBox="0 0 24 24" fill="#fff" aria-hidden="true">${P[k]}</svg>`;
window.appScreen=(app,c)=>app==='tt'?`
<div class="app tt">
 <div class="tt-top"><span>Following</span><b>For You</b></div>
 <div class="acts">
  <div class="av" style="background-image:url(img/${c.img}.jpg)"><i>+</i></div>
  <div>${g('heart')}<small>${c.likes}</small></div>
  <div>${g('bubble')}<small>${c.comments}</small></div>
  <div>${g('mark')}<small>${c.saves}</small></div>
  <div>${g('share')}<small>${c.shares}</small></div>
  <div class="disc" style="background-image:url(img/${c.img}.jpg)"></div>
 </div>
 <div class="meta"><b>${c.handle}</b><p>${c.hook} <span>#sidehustle #worklife</span></p><div class="snd">&#9835; original sound - ${c.handle}</div></div>
 <div class="tt-nav">${g('home')}${g('friends')}<span class="plus">+</span>${g('inbox')}${g('user')}</div>
</div>`:`
<div class="app ig">
 <div class="ig-top"><b>Reels</b>${g('cam')}</div>
 <div class="acts">
  <div>${g('igHeart')}<small>${c.likes}</small></div>
  <div>${g('igBubble')}<small>${c.comments}</small></div>
  <div>${g('igSend')}<small>${c.shares}</small></div>
  <div>${g('dots')}</div>
  <div class="aud" style="background-image:url(img/${c.img}.jpg)"></div>
 </div>
 <div class="meta"><div class="who"><span class="av" style="background-image:url(img/${c.img}.jpg)"></span><b>${c.handle}</b><em>Follow</em></div><p>${c.hook}</p><div class="snd">&#9835; ${c.handle} &middot; Original audio</div></div>
 <div class="ig-nav">${g('igHome')}${g('igSearch')}${g('igAdd')}${g('igReels')}<span class="me" style="background-image:url(img/${c.img}.jpg)"></span></div>
</div>`;
window.CREATORS=[
 {img:'c1',app:'ig',handle:'sarah.lim',hook:'What my manager doesn\'t know I do after six',likes:'24.1K',comments:'612',shares:'1,904',saves:'3,210',who:'Corporate women'},
 {img:'c2',app:'tt',handle:'maya.torres',hook:'Why I started something of my own at 23',likes:'48.6K',comments:'1,287',shares:'5,412',saves:'7,035',who:'Women 20 to 25'},
 {img:'c3',app:'tt',handle:'jordan.reyes',hook:'I close for a living. So I asked why not for me',likes:'31.9K',comments:'904',shares:'2,377',saves:'4,118',who:'High-ticket sales'},
 {img:'c4',app:'ig',handle:'priya.k',hook:'Car park debrief after another 10 hour day',likes:'17.4K',comments:'388',shares:'1,126',saves:'2,040',who:'Corporate women'},
 {img:'c5',app:'tt',handle:'chris.patel',hook:'The skill from my sales job I now use for myself',likes:'22.8K',comments:'531',shares:'1,688',saves:'2,906',who:'High-ticket sales'},
 {img:'c6',app:'ig',handle:'tash.reid',hook:'After my shift I go to work on this',likes:'39.2K',comments:'1,045',shares:'3,371',saves:'5,580',who:'Women 20 to 25'}
];
}
