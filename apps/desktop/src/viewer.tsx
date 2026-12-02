import Maximize from 'lucide-react/icons/maximize-2';
import RotateCcw from 'lucide-react/icons/rotate-ccw';
import X from 'lucide-react/icons/x';
import ZoomIn from 'lucide-react/icons/zoom-in';
import ZoomOut from 'lucide-react/icons/zoom-out';
import { useEffect, useState } from 'react';
import { TransformComponent, TransformWrapper, useControls } from 'react-zoom-pan-pinch';
import { photoUrl, useApp } from './app';
import { Modal, Tip } from './ui';

export function usePhoto(signalId: string, photoId: string) {
  const [state, setState] = useState<{ url?: string; failed?: boolean }>({});
  useEffect(() => {
    let live = true;
    setState({});
    photoUrl(signalId, photoId).then(
      (url) => live && setState({ url }),
      () => live && setState({ failed: true })
    );
    return () => void (live = false);
  }, [signalId, photoId]);
  return state;
}

export function Photo({ signalId, photoId, className, alt = '' }: { signalId: string; photoId: string; className: string; alt?: string }) {
  const { url, failed } = usePhoto(signalId, photoId);
  return url ? <img src={url} alt={alt} className={className} /> : <div className={`${failed ? 'bg-stone' : 'skeleton'} ${className}`} />;
}

function Controls({ onExpand, onClose }: { onExpand?: () => void; onClose?: () => void }) {
  const { tr } = useApp();
  const { zoomIn, zoomOut, resetTransform } = useControls();
  const buttons = [
    [tr('zoomIn'), ZoomIn, () => zoomIn()],
    [tr('zoomOut'), ZoomOut, () => zoomOut()],
    [tr('zoomReset'), RotateCcw, () => resetTransform()],
    ...(onExpand ? [[tr('expandPhoto'), Maximize, onExpand] as const] : []),
    ...(onClose ? [[tr('close'), X, onClose] as const] : [])
  ] as const;
  return (
    <div className="bg-surface border-line absolute top-2 right-2 z-10 flex gap-1 rounded-[12px] border p-1">
      {buttons.map(([label, Icon, action]) => (
        <Tip key={label} label={label}>
          <button type="button" aria-label={label} className="btn btn-sm border-transparent px-2" onClick={action}>
            <Icon size={16} aria-hidden />
          </button>
        </Tip>
      ))}
    </div>
  );
}

const Canvas = ({ url, alt, className, onExpand, onClose }: { url: string; alt: string; className: string; onExpand?: () => void; onClose?: () => void }) => (
  <TransformWrapper maxScale={8} doubleClick={{ mode: 'zoomIn' }}>
    <div className="relative">
      <Controls onExpand={onExpand} onClose={onClose} />
      {/* Wheel zooms, drag pans, double click zooms in. */}
      <TransformComponent wrapperStyle={{ width: '100%' }} contentStyle={{ width: '100%' }} wrapperClass="bg-stone rounded-[12px] cursor-grab">
        <img src={url} alt={alt} className={`w-full object-contain ${className}`} />
      </TransformComponent>
    </div>
  </TransformWrapper>
);

export function PhotoViewer({ signalId, photoId, alt }: { signalId: string; photoId: string; alt: string }) {
  const { url, failed } = usePhoto(signalId, photoId);
  const [open, setOpen] = useState(false);
  if (!url) return <div className={`${failed ? 'bg-stone' : 'skeleton'} h-80 rounded-[12px]`} />;
  return (
    <>
      <Canvas url={url} alt={alt} className="h-80" onExpand={() => setOpen(true)} />
      <Modal open={open} onClose={() => setOpen(false)} title={alt} className="w-[1200px] p-3">
        <Canvas url={url} alt={alt} className="h-[75vh]" onClose={() => setOpen(false)} />
      </Modal>
    </>
  );
}
