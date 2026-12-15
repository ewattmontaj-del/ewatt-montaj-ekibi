import React, { useState, useRef, useEffect, useCallback } from 'react';
import { ChevronDown, ChevronUp, Check } from 'lucide-react';

interface CustomSelectOption {
  value: string;
  label: string;
  icon?: React.ReactNode;
}

interface CustomSelectProps {
  label: string;
  required?: boolean;
  value: string;
  onChange: (value: string) => void;
  options: CustomSelectOption[];
  placeholder?: string;
  error?: string;
  disabled?: boolean;
  className?: string;
  icon?: React.ReactNode;
}

/**
 * Koyu/turkuaz temaya uygun özelleştirilebilir açılır seçim kutusu (Custom Select).
 * - Tıklandığında aşağı/aşağı veya yukarı açılır (alan yoksa yukarı)
 * - Seçili öğe check ile işaretlenir
 * - Klavye navigasyonu (ArrowUp/Down, Enter, Escape) desteklenir
 * - Dışarı tıklayınca kapanır
 */
export const CustomSelect: React.FC<CustomSelectProps> = ({
  label,
  required = false,
  value,
  onChange,
  options,
  placeholder = 'Seçiniz...',
  error,
  disabled = false,
  className = '',
  icon,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [focusedIndex, setFocusedIndex] = useState(-1);
  const [openUpward, setOpenUpward] = useState(false);
  const selectRef = useRef<HTMLDivElement>(null);
  const optionsRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  // Dışarı tıklayınca kapat
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (selectRef.current && !selectRef.current.contains(event.target as Node)) {
        setIsOpen(false);
        setFocusedIndex(-1);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const openMenu = useCallback(() => {
    const rect = buttonRef.current?.getBoundingClientRect();
    if (rect) {
      const spaceBelow = window.innerHeight - rect.bottom;
      const spaceAbove = rect.top;
      const menuHeight = Math.min(options.length * 44 + 16, 256);
      setOpenUpward(spaceBelow < menuHeight && spaceAbove > spaceBelow);
    } else {
      setOpenUpward(false);
    }
    setIsOpen(true);
    setFocusedIndex(0);
  }, [options.length]);

  // Klavye navigasyonu
  const handleKeyDown = useCallback(
    (event: React.KeyboardEvent) => {
      if (!isOpen) {
        if (event.key === 'Enter' || event.key === ' ' || event.key === 'ArrowDown') {
          event.preventDefault();
          openMenu();
        }
        return;
      }

      switch (event.key) {
        case 'ArrowDown':
          event.preventDefault();
          setFocusedIndex((prev) => Math.min(prev + 1, options.length - 1));
          break;
        case 'ArrowUp':
          event.preventDefault();
          setFocusedIndex((prev) => Math.max(prev - 1, -1));
          break;
        case 'Enter':
        case ' ':
          event.preventDefault();
          if (focusedIndex >= 0) {
            onChange(options[focusedIndex].value);
            setIsOpen(false);
            setFocusedIndex(-1);
          }
          break;
        case 'Escape':
          event.preventDefault();
          setIsOpen(false);
          setFocusedIndex(-1);
          break;
        case 'Tab':
          setIsOpen(false);
          setFocusedIndex(-1);
          break;
      }
    },
    [isOpen, focusedIndex, options, onChange, openMenu]
  );

  // Seçili option'ı bul
  const selectedOption = options.find((opt) => opt.value === value);

  const toggleOpen = () => {
    if (disabled) return;
    if (isOpen) {
      setIsOpen(false);
      setFocusedIndex(-1);
    } else {
      openMenu();
    }
  };

  const handleOptionClick = (optionValue: string) => {
    onChange(optionValue);
    setIsOpen(false);
    setFocusedIndex(-1);
  };

  return (
    <div className={`w-full ${className}`}>
      <label className="block text-xs font-bold text-gray-300 uppercase tracking-wider mb-1.5 flex items-center gap-1.5">
        {icon && <span className="text-[#2D9CDB]">{icon}</span>}
        {label} {required && <span className="text-red-400">*</span>}
      </label>

      <div ref={selectRef} className="relative">
        {/* Seçili değer / placeholder butonu */}
        <button
          ref={buttonRef}
          type="button"
          onClick={toggleOpen}
          onKeyDown={handleKeyDown}
          disabled={disabled}
          aria-haspopup="listbox"
          aria-expanded={isOpen}
          aria-label={label}
          className={`w-full px-4 py-2.5 rounded-xl border transition-all text-left flex items-center justify-between gap-2 focus:outline-hidden focus:ring-1 focus:ring-[#2ED9A0] ${
            disabled
              ? 'border-gray-700 bg-[#0e1b33] text-gray-500 cursor-not-allowed'
              : error
              ? 'border-red-500/60 bg-[#1a1a2e] text-white'
              : isOpen
              ? 'border-[#2ED9A0] bg-[#13233F] text-white shadow-lg shadow-[#2ED9A0]/10'
              : 'border-gray-700 bg-[#0e1b33] text-white hover:bg-[#13233F] hover:border-[#2D9CDB]/50'
          }`}
        >
          <span className="truncate font-medium text-sm flex-1 min-w-0">
            {selectedOption?.label || placeholder}
          </span>
          {isOpen ? (
            <ChevronUp className="w-4 h-4 shrink-0 text-[#2ED9A0] stroke-[2]" />
          ) : (
            <ChevronDown className="w-4 h-4 shrink-0 text-gray-400 stroke-[2]" />
          )}
        </button>

        {/* Açılan liste */}
        {isOpen && (
          <div
            ref={optionsRef}
            role="listbox"
            aria-label={label}
            className={`absolute z-50 w-full max-h-64 overflow-y-auto overscroll-contain rounded-xl border border-[#2D9CDB]/40 bg-[#0e1b33] shadow-2xl ring-1 ring-[#2ED9A0]/20 animate-in fade-in-0 zoom-in-95 duration-150 ${
              openUpward ? 'bottom-full mb-2' : 'top-full mt-1.5'
            }`}
          >
            {options.map((option, index) => (
              <button
                key={option.value}
                type="button"
                role="option"
                aria-selected={value === option.value}
                onClick={() => handleOptionClick(option.value)}
                onMouseEnter={() => setFocusedIndex(index)}
                className={`w-full px-4 py-2.5 text-left transition-all flex items-center gap-2 ${
                  value === option.value
                    ? 'bg-[#2ED9A0]/15 text-[#2ED9A0]'
                    : index === focusedIndex
                    ? 'bg-[#1a3158] text-white'
                    : 'text-gray-300 hover:bg-[#13233F] hover:text-white'
                }`}
              >
                {option.icon && (
                  <span className="shrink-0 w-5 h-5 flex items-center justify-center">
                    {option.icon}
                  </span>
                )}
                <span className="flex-1 truncate font-medium text-sm">{option.label}</span>
                {value === option.value && (
                  <Check className="w-4 h-4 shrink-0 stroke-[3] text-[#2ED9A0]" />
                )}
              </button>
            ))}
          </div>
        )}
      </div>

      {error && (
        <p className="mt-1.5 text-[11px] text-red-400 flex items-center gap-1">
          <span className="w-3 h-3 rounded-full bg-red-500/20 flex items-center justify-center">
            <Check className="w-2.5 h-2.5 text-red-400" />
          </span>
          {error}
        </p>
      )}
    </div>
  );
};

export default CustomSelect;
