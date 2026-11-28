import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  FileText,
  FileUp,
  Loader2,
  Trash2,
  Upload,
  X,
  ArrowUp,
  ArrowDown,
  AlertCircle,
} from 'lucide-react';
import { fileToBase64Part } from '../utils/format.ts';
import type { AnalyzedBill, AppPage, BillWorkspaceTab } from '../types.ts';

interface QueuedPage {
  id: string;
  name: string;
  mimeType: string;
  base64: string;
  previewUrl?: string;
}

interface UploadBillPageProps {
  token: string | null;
  onAnalysisComplete: (bill: AnalyzedBill) => void;
  onAnalyzeSample: () => Promise<void>;
  isAnalyzingSample: boolean;
  onNavigate: (page: AppPage, tab?: BillWorkspaceTab) => void;
}

export const UploadBillPage: React.FC<UploadBillPageProps> = ({
  token,
  onAnalysisComplete,
  onAnalyzeSample,
  isAnalyzingSample,
  onNavigate,
}) => {
  const [mode, setMode] = useState<'files' | 'text'>('files');
  const [queuedPages, setQueuedPages] = useState<QueuedPage[]>([]);
  const [rawText, setRawText] = useState('');
  const [isDragging, setIsDragging] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const stopCamera = () => {
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    setCameraOpen(false);
  };

  useEffect(() => {
    return () => {
      if (streamRef.current) {
        for (const track of streamRef.current.getTracks()) {
          track.stop();
        }
      }
    };
  }, []);

  const openCamera = async () => {
    setCameraError(null);
    setError(null);
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setCameraError('Camera access is not supported here. Upload a photo instead.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
        audio: false,
      });
      streamRef.current = stream;
      setCameraOpen(true);
      requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
        }
      });
    } catch (err) {
      setCameraError(
        err instanceof Error
          ? `Unable to access camera: ${err.message}.`
          : 'Camera permission was denied.'
      );
    }
  };

  const captureCameraFrame = () => {
    const video = videoRef.current;
    if (!video) return;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth || 1280;
    canvas.height = video.videoHeight || 960;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.9);
    const base64 = dataUrl.split(',')[1] || '';
    const pageNum = queuedPages.length + 1;
    setQueuedPages((prev) => [
      ...prev,
      {
        id: `cam-${Date.now()}-${pageNum}`,
        name: `Camera_Scan_Page_${pageNum}.jpg`,
        mimeType: 'image/jpeg',
        base64,
        previewUrl: dataUrl,
      },
    ]);
  };

  const handleFilesSelected = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setError(null);
    const allowed = ['application/pdf', 'image/jpeg', 'image/jpg', 'image/png', 'image/webp'];
    const nextPages: QueuedPage[] = [];
    for (const file of Array.from(fileList)) {
      const isPdf = file.name.toLowerCase().endsWith('.pdf');
      const mime = file.type || (isPdf ? 'application/pdf' : '');
      if (!allowed.includes(mime.toLowerCase())) {
        setError(`Unsupported file "${file.name}". Please upload PDF, JPG, or PNG files.`);
        continue;
      }
      if (queuedPages.length + nextPages.length >= 10) {
        setError('Maximum 10 pages can be combined in a single analysis.');
        break;
      }
      try {
        const encoded = await fileToBase64Part(file);
        nextPages.push({
          id: `${file.name}-${Date.now()}-${Math.random()}`,
          ...encoded,
        });
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Error reading selected file.');
      }
    }
    if (nextPages.length > 0) {
      setQueuedPages((prev) => [...prev, ...nextPages]);
    }
  };

  const movePage = (index: number, dir: -1 | 1) => {
    const target = index + dir;
    if (target < 0 || target >= queuedPages.length) return;
    setQueuedPages((prev) => {
      const copy = [...prev];
      const [item] = copy.splice(index, 1);
      copy.splice(target, 0, item);
      return copy;
    });
  };

  const removePage = (id: string) => {
    setQueuedPages((prev) => prev.filter((p) => p.id !== id));
  };

  const submitAnalysis = async () => {
    setError(null);
    if (mode === 'files' && queuedPages.length === 0) {
      setError('Add at least one PDF, JPG, PNG, or camera-captured page.');
      return;
    }
    if (mode === 'text' && rawText.trim().length < 20) {
      setError('Paste the itemized hospital bill text before analyzing.');
      return;
    }

    setIsProcessing(true);
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token) headers.Authorization = `Bearer ${token}`;

      const res = await fetch('/api/bills/analyze', {
        method: 'POST',
        headers,
        body: JSON.stringify(
          mode === 'files'
            ? {
                files: queuedPages.map((p) => ({
                  name: p.name,
                  mimeType: p.mimeType,
                  base64: p.base64,
                })),
              }
            : { rawText }
        ),
      });

      const data = (await res.json()) as { bill?: AnalyzedBill; error?: string };
      if (!res.ok || !data.bill) {
        throw new Error(data.error || 'Unable to analyze hospital bill.');
      }
      stopCamera();
      onAnalysisComplete(data.bill);
      onNavigate('review', 'breakdown');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Analysis failed. Please try again.');
    } finally {
      setIsProcessing(false);
    }
  };

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-[#0b1f1d]">Upload Hospital Bill</h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Combine multi-page PDFs, photos, or camera scans into one audit.
          </p>
        </div>
        <button
          type="button"
          onClick={onAnalyzeSample}
          disabled={isAnalyzingSample || isProcessing}
          className="px-4 py-2 text-xs font-semibold text-[#0b2e2b] bg-white border border-emerald-950/15 hover:bg-emerald-50/60 rounded-lg transition-colors whitespace-nowrap shrink-0 self-start cursor-pointer disabled:opacity-60"
        >
          {isAnalyzingSample ? 'Analyzing Sample...' : 'Try Sample Bill'}
        </button>
      </div>

      <div className="inline-flex items-center gap-1 p-1 bg-emerald-950/5 rounded-lg">
        <button
          type="button"
          onClick={() => setMode('files')}
          className={`px-4 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
            mode === 'files'
              ? 'bg-white text-[#0b1f1d] shadow-sm'
              : 'text-slate-600 hover:text-[#0b1f1d]'
          }`}
        >
          Files &amp; Camera
        </button>
        <button
          type="button"
          onClick={() => setMode('text')}
          className={`px-4 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
            mode === 'text'
              ? 'bg-white text-[#0b1f1d] shadow-sm'
              : 'text-slate-600 hover:text-[#0b1f1d]'
          }`}
        >
          Paste Text
        </button>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800 flex items-start gap-2.5">
          <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {mode === 'files' ? (
        <div className="space-y-4">
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragging(false);
              void handleFilesSelected(e.dataTransfer.files);
            }}
            className={`bg-white border-2 border-dashed rounded-2xl p-10 text-center transition-colors ${
              isDragging ? 'border-teal-700 bg-teal-50/30' : 'border-emerald-950/15'
            }`}
          >
            <FileUp className="w-9 h-9 text-teal-700 mx-auto mb-3" />
            <h2 className="font-display text-base font-semibold text-[#0b1f1d]">
              Drop bill pages here
            </h2>
            <p className="text-xs text-slate-500 mt-1">PDF, JPG, or PNG · Up to 10 pages</p>

            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,image/jpeg,image/png,image/webp"
              multiple
              className="hidden"
              onChange={(e) => void handleFilesSelected(e.target.files)}
            />

            <div className="mt-5 flex flex-wrap justify-center gap-3">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-[#0b2e2b] hover:bg-[#13423e] rounded-lg transition-colors cursor-pointer"
              >
                <Upload className="w-4 h-4" />
                Select Files
              </button>
              <button
                type="button"
                onClick={() => (cameraOpen ? stopCamera() : void openCamera())}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-[#0b2e2b] bg-white border border-emerald-950/15 hover:bg-emerald-50/50 rounded-lg transition-colors cursor-pointer"
              >
                <Camera className="w-4 h-4" />
                {cameraOpen ? 'Close Camera' : 'Camera Scan'}
              </button>
            </div>
          </div>

          {cameraError && (
            <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-3">
              {cameraError}
            </p>
          )}

          {cameraOpen && (
            <div className="bg-[#0b2e2b] rounded-2xl p-4 text-white space-y-3">
              <div className="flex items-center justify-between">
                <p className="text-xs font-medium text-emerald-100">
                  Align invoice page clearly and capture
                </p>
                <button
                  type="button"
                  onClick={stopCamera}
                  className="text-xs text-emerald-200 hover:text-white inline-flex items-center gap-1 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                  Close
                </button>
              </div>
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                className="w-full max-h-72 object-contain rounded-lg bg-black"
              />
              <div className="flex justify-center">
                <button
                  type="button"
                  onClick={captureCameraFrame}
                  className="inline-flex items-center gap-2 px-5 py-2 text-sm font-semibold text-[#0b2e2b] bg-white hover:bg-emerald-50 rounded-lg cursor-pointer"
                >
                  <Camera className="w-4 h-4" />
                  Capture Page
                </button>
              </div>
            </div>
          )}

          {queuedPages.length > 0 && (
            <div className="bg-white border border-emerald-950/10 rounded-2xl overflow-hidden">
              <div className="px-5 py-3 border-b border-emerald-950/10 flex items-center justify-between">
                <span className="font-display text-sm font-semibold text-[#0b1f1d]">
                  Queued Pages ({queuedPages.length}/10)
                </span>
                <button
                  type="button"
                  onClick={() => setQueuedPages([])}
                  className="text-xs text-slate-500 hover:text-red-700 cursor-pointer"
                >
                  Clear
                </button>
              </div>
              <ul className="divide-y divide-slate-100">
                {queuedPages.map((page, index) => (
                  <li key={page.id} className="px-5 py-3 flex items-center justify-between gap-4">
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="font-mono text-xs text-slate-500 w-6">P{index + 1}</span>
                      {page.previewUrl ? (
                        <img
                          src={page.previewUrl}
                          alt={page.name}
                          className="w-10 h-10 object-cover rounded border border-slate-200 shrink-0"
                        />
                      ) : (
                        <div className="w-10 h-10 rounded border border-slate-200 bg-slate-50 flex items-center justify-center shrink-0">
                          <FileText className="w-4 h-4 text-teal-700" />
                        </div>
                      )}
                      <span className="text-sm font-medium text-[#0b1f1d] truncate">
                        {page.name}
                      </span>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => movePage(index, -1)}
                        disabled={index === 0}
                        className="p-1.5 text-slate-500 hover:text-[#0b1f1d] disabled:opacity-30 cursor-pointer"
                      >
                        <ArrowUp className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => movePage(index, 1)}
                        disabled={index === queuedPages.length - 1}
                        className="p-1.5 text-slate-500 hover:text-[#0b1f1d] disabled:opacity-30 cursor-pointer"
                      >
                        <ArrowDown className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => removePage(page.id)}
                        className="p-1.5 text-slate-400 hover:text-red-700 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      ) : (
        <div className="bg-white border border-emerald-950/10 rounded-2xl p-5">
          <textarea
            rows={9}
            value={rawText}
            onChange={(e) => setRawText(e.target.value)}
            placeholder="Paste hospital details, dates, and itemized charges..."
            className="w-full rounded-lg border border-slate-200 px-3.5 py-2.5 text-sm font-mono text-slate-800 focus:outline-none focus:ring-2 focus:ring-teal-700"
          />
        </div>
      )}

      <div className="flex justify-end">
        <button
          type="button"
          onClick={() => void submitAnalysis()}
          disabled={isProcessing}
          className="inline-flex items-center gap-2 px-6 py-2.5 text-sm font-semibold text-white bg-[#0b2e2b] hover:bg-[#13423e] rounded-lg transition-colors cursor-pointer disabled:opacity-60"
        >
          {isProcessing ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              Analyzing Bill...
            </>
          ) : (
            'Analyze Hospital Bill'
          )}
        </button>
      </div>
    </div>
  );
};
