module.exports = `
/* v4: hub.css .balance is 500 weight, -.03em. Cards 12 like hub .card. One toast spot (top). */
.balance{font-weight:500;letter-spacing:-.03em}
.sheet{border-radius:12px 12px 0 0}
.feed .card{border-radius:12px}
.hexw{display:flex;align-items:center;gap:8px}
.hexw .hex{width:20px;height:22px;display:block}
.lvtext{font:500 13px/16px var(--ff);color:var(--muted-foreground)}.lvtext b{color:var(--foreground);font-weight:600}
.segs2{display:block;width:62px;height:4px}.segs2 rect{fill:var(--g4)}.segs2 rect.on{fill:var(--primary)}
.cap{color:var(--t69);font-size:15px;line-height:22px}
.clamp{display:-webkit-box;-webkit-box-orient:vertical;overflow:hidden}
.amt.pend{color:var(--muted-foreground)}
.stile{display:grid;place-items:center;width:32px;height:32px;border-radius:8px;border:1px solid var(--border);background:var(--muted);font:500 14px/1 var(--ff);color:var(--muted-foreground);flex:none}
.stile.on{background:var(--primary);border-color:transparent;color:#fff}
.stile.done{color:var(--foreground)}
.btn.primary.off{opacity:.5}
`;
