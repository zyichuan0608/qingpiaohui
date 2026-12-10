import { useRef, useState } from 'react';
import { FolderUp, Upload } from 'lucide-react';

interface DropZoneProps {
  loading: boolean;
  progressMsg?: string;
  onFilesAdded: (files: File[]) => void;
}

export function DropZone({ loading, progressMsg, onFilesAdded }: DropZoneProps) {
  const [dragging, setDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const dirInputRef = useRef<HTMLInputElement | null>(null);

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    const files = Array.from(e.dataTransfer.files);
    if (files.length > 0) {
      onFilesAdded(files);
    }
  };

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={handleDrop}
      className={`rounded-[4px] border border-dashed p-4 text-center transition-colors duration-150 ${
        dragging
          ? 'border-[#1E4D45] bg-[#EDF4F2]'
          : 'border-[#C8C0B0] bg-[#F7F4EC] hover:border-[#1E4D45]/70'
      }`}
    >
      <p className="text-sm font-bold text-[#1A1917]">
        {loading ? (progressMsg || '正在本地解析与离线识图...') : '将发票 PDF / 图片拖入此处'}
      </p>
      <p className="mt-1 text-xs text-[#57534E]">
        支持数电票 PDF / XML、扫描件 PDF 及 JPG / PNG 图片
      </p>

      <div className="mt-3.5 grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className="inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-[4px] bg-[#1E4D45] px-3 py-2 text-xs font-semibold text-[#FCFBF8] transition-colors duration-150 hover:bg-[#173B35]"
        >
          <Upload className="h-3.5 w-3.5" />
          <span>多选票据</span>
        </button>

        <button
          type="button"
          onClick={() => dirInputRef.current?.click()}
          className="inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-[4px] border border-[#C8C0B0] bg-[#FCFBF8] px-3 py-2 text-xs font-semibold text-[#1A1917] transition-colors duration-150 hover:border-[#1A1917]"
        >
          <FolderUp className="h-3.5 w-3.5 text-[#57534E]" />
          <span>整文件夹</span>
        </button>
      </div>

      <input
        ref={fileInputRef}
        data-testid="file-upload-input"
        type="file"
        multiple
        accept=".pdf,.xml,.jpg,.jpeg,.png,.webp,.bmp"
        className="hidden"
        onChange={(e) => {
          const files = e.target.files ? Array.from(e.target.files) : [];
          if (files.length > 0) onFilesAdded(files);
          e.target.value = '';
        }}
      />

      <input
        ref={dirInputRef}
        type="file"
        multiple
        // @ts-expect-error webkitdirectory is supported by Chromium/Edge/Safari
        webkitdirectory=""
        className="hidden"
        onChange={(e) => {
          const files = e.target.files ? Array.from(e.target.files) : [];
          if (files.length > 0) onFilesAdded(files);
          e.target.value = '';
        }}
      />
    </div>
  );
}
