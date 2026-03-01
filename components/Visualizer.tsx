
import React, { useEffect, useState, useRef } from 'react';

interface VisualizerProps {
  isActive: boolean;
  color?: string;
  type?: 'ai' | 'user';
}

export const Visualizer: React.FC<VisualizerProps> = ({ 
  isActive, 
  color = "#60a5fa", 
  type = 'ai' 
}) => {
  const barCount = 30; // Increased bar count for better resolution
  const [heights, setHeights] = useState<number[]>(Array(barCount).fill(6));
  const animationRef = useRef<number>(0);
  const offsetRef = useRef<number>(0);

  useEffect(() => {
    if (!isActive) {
      // Smoothly transition back to baseline
      const timeout = setTimeout(() => {
        setHeights(Array(barCount).fill(6));
      }, 150);
      if (animationRef.current) cancelAnimationFrame(animationRef.current);
      return () => clearTimeout(timeout);
    }

    const animate = () => {
      offsetRef.current += 0.2;
      
      setHeights(prev => {
        return prev.map((_, i) => {
          let h = 6;
          if (type === 'ai') {
            // AI: Rhythmic, cleaner wave
            const centerDist = Math.abs(i - (barCount / 2)) / (barCount / 2);
            const multiplier = 1 - centerDist;
            h = 6 + (Math.sin(offsetRef.current + i * 0.3) * 20 + 20) * multiplier;
          } else {
            // User: More organic and erratic
            const noise = Math.random() * 8;
            h = 6 + (Math.sin(offsetRef.current * 1.5 + i * 0.6) * 15 + 15) + noise;
          }
          return h;
        });
      });
      
      animationRef.current = requestAnimationFrame(animate);
    };

    animate();
    return () => {
      if (animationRef.current) cancelAnimationFrame(animationRef.current);
    };
  }, [isActive, type]);

  return (
    <div className="flex items-center justify-center gap-[4px] h-20 w-full">
      {heights.map((h, i) => (
        <div
          key={i}
          className="w-[3px] rounded-full transition-all duration-75 ease-out"
          style={{ 
            height: `${h}px`, 
            backgroundColor: color,
            opacity: 0.9,
            boxShadow: isActive ? `0 0 15px ${color}66` : 'none'
          }}
        />
      ))}
    </div>
  );
};
