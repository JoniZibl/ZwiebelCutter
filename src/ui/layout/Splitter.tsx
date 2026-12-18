/** Ziehbarer Trenner zwischen Bereichen */
export function Splitter({ dir, onDrag }: { dir: 'h' | 'v'; onDrag: (delta: number) => void }) {
  return (
    <div
      className={`group relative z-10 flex shrink-0 items-center justify-center ${dir === 'h' ? 'w-2 cursor-col-resize' : 'h-2 cursor-row-resize'}`}
      onPointerDown={(e) => {
        e.preventDefault();
        let last = dir === 'h' ? e.clientX : e.clientY;
        const move = (ev: PointerEvent) => {
          const cur = dir === 'h' ? ev.clientX : ev.clientY;
          onDrag(cur - last);
          last = cur;
        };
        const up = () => {
          window.removeEventListener('pointermove', move);
          window.removeEventListener('pointerup', up);
          document.body.style.cursor = '';
        };
        document.body.style.cursor = dir === 'h' ? 'col-resize' : 'row-resize';
        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', up);
      }}
    >
      <div className={`rounded-full bg-transparent transition-colors group-hover:bg-accent/70 ${dir === 'h' ? 'h-10 w-[0.24rem]' : 'h-[0.24rem] w-10'}`} />
    </div>
  );
}
