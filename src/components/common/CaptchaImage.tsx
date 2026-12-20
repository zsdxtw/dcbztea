import { useEffect, useRef } from 'react';

const INK = ['#01795D', '#028A6B', '#015F4A', '#3E6B5E'];
const dprOf = () => Math.min(2, window.devicePixelRatio || 1);

/** 图形验证码图片：按 code 绘制 4 位字符与干扰线，点击刷新（看不清时点击更换） */
export default function CaptchaImage({ code, onRefresh, className }: { code: string; onRefresh: () => void; className: string }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const dpr = dprOf();
    const w = canvas.width / dpr;
    const h = canvas.height / dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#F3F7F5';
    ctx.fillRect(0, 0, w, h);

    for (let i = 0; i < 5; i += 1) {
      ctx.strokeStyle = `rgba(1, 121, 93, ${0.08 + Math.random() * 0.08})`;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(Math.random() * w, Math.random() * h);
      ctx.bezierCurveTo(Math.random() * w, Math.random() * h, Math.random() * w, Math.random() * h, Math.random() * w, Math.random() * h);
      ctx.stroke();
    }

    ctx.font = '600 24px Georgia, "Times New Roman", serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    code.split('').forEach((ch, i) => {
      ctx.save();
      ctx.translate(15 + i * 25 + (Math.random() * 4 - 2), h / 2 + (Math.random() * 6 - 3));
      ctx.rotate((Math.random() - 0.5) * 0.5);
      ctx.fillStyle = INK[i % INK.length];
      ctx.fillText(ch, 0, 0);
      ctx.restore();
    });

    ctx.fillStyle = 'rgba(30, 38, 34, 0.22)';
    for (let i = 0; i < 40; i += 1) ctx.fillRect(Math.random() * w, Math.random() * h, 1.5, 1.5);
  }, [code]);

  return (
    <canvas
      ref={ref}
      width={104 * dprOf()}
      height={44 * dprOf()}
      className={className}
      title="看不清？点击刷新验证码"
      role="button"
      aria-label="图形验证码，点击刷新"
      onClick={onRefresh}
    />
  );
}
