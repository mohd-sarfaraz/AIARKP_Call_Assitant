
import React, { useState, useEffect, useRef, useCallback } from 'react';
import { GoogleGenAI, LiveServerMessage, Modality, Blob } from '@google/genai';
import { X, PhoneCall, Mic, MicOff, Settings, AlertCircle, School } from 'lucide-react';
import { COLLEGE_DATA } from '../constants';
import { Visualizer } from './Visualizer';

// Utility functions for audio encoding/decoding as per Google GenAI SDK requirements
function encode(bytes: Uint8Array) {
  let binary = '';
  const len = bytes.byteLength;
  for (let i = 0; i < len; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function decode(base64: string) {
  const binaryString = atob(base64);
  const len = binaryString.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binaryString.charCodeAt(i);
  }
  return bytes;
}

async function decodeAudioData(
  data: Uint8Array,
  ctx: AudioContext,
  sampleRate: number,
  numChannels: number,
): Promise<AudioBuffer> {
  const dataInt16 = new Int16Array(data.buffer);
  const frameCount = dataInt16.length / numChannels;
  const buffer = ctx.createBuffer(numChannels, frameCount, sampleRate);

  for (let channel = 0; channel < numChannels; channel++) {
    const channelData = buffer.getChannelData(channel);
    for (let i = 0; i < frameCount; i++) {
      channelData[i] = dataInt16[i * numChannels + channel] / 32768.0;
    }
  }
  return buffer;
}

export const VoiceAssistant: React.FC = () => {
  const [isOpen, setIsOpen] = useState(false);
  const [isConnecting, setIsConnecting] = useState(false);
  const [isActive, setIsActive] = useState(false);
  const [isAiTalking, setIsAiTalking] = useState(false);
  const [isUserTalking, setIsUserTalking] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isMutedRef = useRef(false);
  const isActiveRef = useRef(false);
  const sessionRef = useRef<any>(null);
  const audioContextsRef = useRef<{ input?: AudioContext; output?: AudioContext }>({});
  const sourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
  const nextStartTimeRef = useRef(0);
  const streamRef = useRef<MediaStream | null>(null);
  const scriptProcessorRef = useRef<ScriptProcessorNode | null>(null);

  const stopCall = useCallback(() => {
    console.debug('Cleaning up Voice Assistant resources...');
    
    isActiveRef.current = false;
    setIsActive(false);

    try {
      if (sessionRef.current) {
        sessionRef.current.close?.();
        sessionRef.current = null;
      }
    } catch (e) {
      console.error("Error closing session:", e);
    }
    
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(track => track.stop());
      streamRef.current = null;
    }
    
    if (scriptProcessorRef.current) {
      scriptProcessorRef.current.onaudioprocess = null;
      scriptProcessorRef.current.disconnect();
      scriptProcessorRef.current = null;
    }

    sourcesRef.current.forEach(source => {
      try { source.stop(); } catch (e) {}
    });
    sourcesRef.current.clear();

    if (audioContextsRef.current.input) {
      audioContextsRef.current.input.close().catch(() => {});
    }
    if (audioContextsRef.current.output) {
      audioContextsRef.current.output.close().catch(() => {});
    }
    audioContextsRef.current = {};
    
    setIsAiTalking(false);
    setIsUserTalking(false);
    setIsConnecting(false);
    nextStartTimeRef.current = 0;
  }, []);

  const startCall = async () => {
    if (isConnecting || isActive) return;

    setIsConnecting(true);
    setIsOpen(true);
    setError(null);
    nextStartTimeRef.current = 0;
    
    try {
      if (!process.env.API_KEY) {
        throw new Error("API configuration error. Please verify the API key.");
      }

      const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });
      
      const inputCtx = new (window.AudioContext || (window as any).webkitAudioContext)({ sampleRate: 16000 });
      const outputCtx = new (window.AudioContext || (window as any).webkitAudioContext)({ sampleRate: 24000 });
      
      await inputCtx.resume();
      await outputCtx.resume();
      
      audioContextsRef.current = { input: inputCtx, output: outputCtx };

      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;

      const systemInstruction = `
        You are the automated calling assistant for Anjuman-I-Islam Abdul Razak Kalsekar Polytechnic (AIRKP) in New Panvel.
        
        Guidelines:
        - Be professional, polite, and helpful.
        - Support English, Hindi, and Marathi.
        - Introduction: "Hello, thank you for calling AIRKP Polytechnic. How can I help you today?"
        - If the user says "Thank you" or "Thanks", respond with: "You're welcome. Thank you for calling, have a nice day!"
        
        Data:
        - Location: ${COLLEGE_DATA.college_info.location}
        - Fees: ${COLLEGE_DATA.fees_structure.annual_fee}
        - Courses: ${COLLEGE_DATA.courses_offered.diploma.join(", ")}
      `;

      // Use a let variable to capture the session from the promise
      let activeSession: any = null;

      const sessionPromise = ai.live.connect({
        model: 'gemini-2.5-flash-native-audio-preview-12-2025',
        callbacks: {
          onopen: () => {
            console.debug('Connection open.');
            setIsConnecting(false);
            setIsActive(true);
            isActiveRef.current = true;
            
            const source = inputCtx.createMediaStreamSource(stream);
            const scriptProcessor = inputCtx.createScriptProcessor(4096, 1, 1);
            scriptProcessorRef.current = scriptProcessor;
            
            scriptProcessor.onaudioprocess = (e) => {
              // Ensure we are active and not muted before processing
              if (!isActiveRef.current || isMutedRef.current) {
                setIsUserTalking(false);
                return;
              }

              const inputData = e.inputBuffer.getChannelData(0);
              let sum = 0;
              for (let i = 0; i < inputData.length; i++) sum += inputData[i] * inputData[i];
              const rms = Math.sqrt(sum / inputData.length);
              setIsUserTalking(rms > 0.015);

              const int16 = new Int16Array(inputData.length);
              for (let i = 0; i < inputData.length; i++) {
                int16[i] = inputData[i] * 32768;
              }
              
              const pcmBlob: Blob = {
                data: encode(new Uint8Array(int16.buffer)),
                mimeType: 'audio/pcm;rate=16000',
              };
              
              if (activeSession) {
                try {
                  activeSession.sendRealtimeInput({ media: pcmBlob });
                } catch (err) {
                  console.error("Error sending audio input:", err);
                }
              }
            };
            
            source.connect(scriptProcessor);
            scriptProcessor.connect(inputCtx.destination);
          },
          onmessage: async (message: LiveServerMessage) => {
            if (!isActiveRef.current) return;

            const base64Audio = message.serverContent?.modelTurn?.parts?.[0]?.inlineData?.data;
            if (base64Audio) {
              setIsAiTalking(true);
              nextStartTimeRef.current = Math.max(nextStartTimeRef.current, outputCtx.currentTime);
              
              try {
                const audioBuffer = await decodeAudioData(decode(base64Audio), outputCtx, 24000, 1);
                const source = outputCtx.createBufferSource();
                source.buffer = audioBuffer;
                source.connect(outputCtx.destination);
                source.onended = () => {
                  sourcesRef.current.delete(source);
                  if (sourcesRef.current.size === 0) setIsAiTalking(false);
                };
                source.start(nextStartTimeRef.current);
                nextStartTimeRef.current += audioBuffer.duration;
                sourcesRef.current.add(source);
              } catch (err) {
                console.error("Audio playback error:", err);
              }
            }

            if (message.serverContent?.interrupted) {
              sourcesRef.current.forEach(s => { try { s.stop(); } catch(e) {} });
              sourcesRef.current.clear();
              nextStartTimeRef.current = 0;
              setIsAiTalking(false);
            }
          },
          onerror: (e: any) => {
            console.error("Live API Error:", e);
            setError("A network error occurred. Please try again later.");
            setIsConnecting(false);
            setIsActive(false);
            isActiveRef.current = false;
          },
          onclose: (e: any) => {
            console.debug("Connection closed.");
            stopCall();
          }
        },
        config: {
          responseModalities: [Modality.AUDIO],
          speechConfig: {
            voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Zephyr' } },
          },
          systemInstruction,
        }
      });

      // Await and store the session globally for the onaudioprocess callback
      activeSession = await sessionPromise;
      sessionRef.current = activeSession;
    } catch (err: any) {
      console.error("Failed to start AI session:", err);
      setError("Network error: Check your connection and try again.");
      setIsConnecting(false);
      stopCall();
    }
  };

  const handleToggleMute = () => {
    const newVal = !isMuted;
    setIsMuted(newVal);
    isMutedRef.current = newVal;
  };

  useEffect(() => {
    return () => stopCall();
  }, [stopCall]);

  return (
    
    <div className="flex flex-col items-center justify-center  text-white p-6 text-center overflow-hidden relative">
      {/* Background Decorative Glow */}
      <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[500px] h-[500px] bg-blue-600/10 rounded-full blur-[120px] -z-10" />

      <div className="flex flex-col items-center z-10">
        <h1 className="text-4xl md:text-5xl font-bold mb-4 tracking-tight">
          AIRKP Polytechnic Official Portal
        </h1>
        <p className="text-slate-400 mb-10 max-w-md text-lg leading-relaxed">
          Welcome to the AI-powered campus assistant. Get instant answers about admissions, departments, and fees.
        </p>
      </div>
      {!isOpen ? (
        <button
          onClick={startCall}
          disabled={isConnecting}
          className="bg-[#1e4eb8] hover:bg-[#2E6F40] disabled:bg-gray-400 text-white px-8 py-5 rounded-full shadow-2xl flex items-center gap-4 group transition-all duration-300 transform hover:scale-105"
        >
          <div className="relative flex items-center justify-center">
            {isConnecting ? (
              <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-white"></div>
            ) : (
              <>
                <Mic size={32} strokeWidth={2} />
                <div className="absolute -top-1 -right-0.5 w-2.5 h-2.5 bg-red-500 rounded-full border-2 border-[#2b65e6]"></div>
              </>
            )}
          
          </div>
          <div className="flex flex-col items-start pr-2">
            <span className="text-xl font-bold leading-tight">AI Voice Assistant</span>
            <span className="text-[10px] font-bold text-white/80 uppercase tracking-widest">
              {isConnecting ? 'CONNECTING...' : 'START CALL'}
            </span>
            
          </div>
          
        </button>
      ) : (
        <div className="fixed inset-0 bg-[#0a0e1a] z-[100] flex flex-col items-center justify-between py-16 animate-in fade-in duration-500">
          <button 
            onClick={() => { setIsOpen(false); stopCall(); }} 
            className="absolute top-8 right-8 text-gray-400 hover:text-white transition-colors p-2"
          >
            <X size={32} />
          </button>

          <div className="flex flex-col items-center gap-6">
            <div className="relative">
              <div className="w-32 h-32 rounded-full bg-blue-900/50 flex items-center justify-center border-2 border-blue-500/20 overflow-hidden">
                <div className={`w-full h-full bg-gradient-to-br from-blue-600 to-indigo-800 flex items-center justify-center ${isActive ? 'animate-pulse' : ''}`}>
                   <School size={48} className="text-white/80" />
                </div>
              </div>
              <div className={`absolute bottom-1 right-3 w-6 h-6 rounded-full border-4 border-[#0a0e1a] ${isActive ? 'bg-emerald-500' : 'bg-amber-500'}`}></div>
            </div>
            <div className="text-center space-y-2">
              <h2 className="text-2xl font-black text-white tracking-wider uppercase">AIRKP AI SUPPORT</h2>
              <p className="text-blue-400 text-sm font-bold tracking-[0.2em] uppercase">
                {isActive ? 'ACTIVE CALL' : 'INITIALIZING'}
              </p>
            </div>
          </div>

          <div className="w-full max-w-xl px-6">
            <div className="bg-[#141a2d]/80 rounded-[2rem] border border-white/5 p-12 flex flex-col items-center gap-8 shadow-2xl relative overflow-hidden">
              <div className="w-full relative z-10">
                <Visualizer 
                  isActive={isAiTalking || isUserTalking || isConnecting} 
                  color={isAiTalking ? "#60a5fa" : isUserTalking ? "#34d399" : "#3b82f6"} 
                  type={isAiTalking ? 'ai' : 'user'} 
                />
              </div>
              <div className="text-center space-y-1 relative z-10">
                <p className="text-gray-500 text-[10px] font-bold uppercase tracking-[0.3em]">
                  {isConnecting ? "HANDSHAKING..." : isAiTalking ? "ASSISTANT SPEAKING" : isUserTalking ? "USER SPEAKING" : "LISTENING..."}
                </p>
              </div>
            </div>
            
            {error && (
              <div className="mt-8 flex flex-col items-center gap-4 max-w-sm mx-auto animate-in slide-in-from-bottom-4">
                <div className="flex items-center gap-3 text-red-500 bg-red-500/10 px-6 py-4 rounded-2xl border border-red-500/20 w-full shadow-lg">
                  <AlertCircle size={20} className="shrink-0" />
                  <p className="text-sm font-bold">{error}</p>
                </div>
                <button
                  onClick={startCall}
                  className="bg-blue-600 hover:bg-blue-700 text-white px-10 py-3 rounded-full font-bold transition-all shadow-xl active:scale-95"
                >
                  Retry Connection
                </button>
              </div>
            )}
          </div>

          <div className="flex items-center gap-8">
            <button 
              onClick={handleToggleMute}
              className={`p-5 rounded-full border transition-all ${isMuted ? 'bg-red-500/20 border-red-500/50 text-red-500' : 'bg-gray-800/50 border-white/5 text-gray-400 hover:bg-gray-800'}`}
            >
              {isMuted ? <MicOff size={24} /> : <Mic size={24} />}
            </button>
            
            <button 
              onClick={() => { setIsOpen(false); stopCall(); }}
              className="p-8 rounded-full bg-[#f44336] text-white shadow-2xl shadow-red-500/40 hover:scale-110 active:scale-95 transition-all transform hover:rotate-12"
            >
              <PhoneCall size={32} className="rotate-[135deg]" />
            </button>
            
            <button className="p-5 rounded-full bg-gray-800/50 border border-white/5 text-gray-400 hover:bg-gray-800 transition-all">
              <Settings size={24} />
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
