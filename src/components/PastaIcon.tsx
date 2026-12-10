import React, { useId } from 'react';
import { GeometryKind } from '../data/pastaShapes';

interface PastaIconProps {
  shapeId: GeometryKind;
  size?: number;
  active?: boolean;
  className?: string;
}

export const PastaIcon: React.FC<PastaIconProps> = ({
  shapeId,
  size = 28,
  active = false,
  className = '',
}) => {
  const uid = useId().replace(/:/g, '');
  const gradId = `pasta-g-${uid}`;
  const darkGradId = `pasta-d-${uid}`;

  const stroke = active ? '#fff1c2' : '#d9a441';
  const ridge = active ? '#8c5a12' : '#7a4d0e';
  const cavity = '#2a1a08';
  const highlight = active ? '#fff7dc' : '#f7dc94';

  const renderShape = () => {
    switch (shapeId) {
      case 'rigatoni':
        return (
          <g transform="rotate(-28 18 18)">
            <path
              d="M7 11 L25 11 C28 11 29.5 14 29.5 18 C29.5 22 28 25 25 25 L7 25 C4.8 25 3.5 22 3.5 18 C3.5 14 4.8 11 7 11 Z"
              fill={`url(#${gradId})`}
              stroke={stroke}
              strokeWidth="1.3"
            />
            <ellipse cx="25.5" cy="18" rx="3.2" ry="6.8" fill={cavity} stroke={stroke} strokeWidth="1.2" />
            <ellipse cx="25.8" cy="18" rx="1.7" ry="4.2" fill="#140b03" />
            <line x1="5.5" y1="13.8" x2="22.5" y2="13.8" stroke={ridge} strokeWidth="1" strokeLinecap="round" />
            <line x1="4.5" y1="16.5" x2="22" y2="16.5" stroke={ridge} strokeWidth="1" strokeLinecap="round" />
            <line x1="4.5" y1="19.5" x2="22" y2="19.5" stroke={ridge} strokeWidth="1" strokeLinecap="round" />
            <line x1="5.5" y1="22.2" x2="22.5" y2="22.2" stroke={ridge} strokeWidth="1" strokeLinecap="round" />
          </g>
        );

      case 'penne_rigate':
        return (
          <g transform="rotate(-32 18 18)">
            <path
              d="M4 21.5 L10 13.5 L31.5 13.5 L25.5 21.5 Z"
              fill={`url(#${gradId})`}
              stroke={stroke}
              strokeWidth="1.3"
              strokeLinejoin="round"
            />
            <path d="M25.5 21.5 L31.5 13.5 C32.5 14.8 31.2 18.8 28.5 20.8 C27.2 21.6 26.2 21.8 25.5 21.5 Z" fill={cavity} stroke={stroke} strokeWidth="1" />
            <line x1="9.2" y1="15.6" x2="28.8" y2="15.6" stroke={ridge} strokeWidth="0.95" />
            <line x1="7.6" y1="17.7" x2="27.2" y2="17.7" stroke={ridge} strokeWidth="0.95" />
            <line x1="6.1" y1="19.8" x2="25.6" y2="19.8" stroke={ridge} strokeWidth="0.95" />
          </g>
        );

      case 'penne_lisce':
        return (
          <g transform="rotate(-32 18 18)">
            <path
              d="M4 21.5 L10 13.5 L31.5 13.5 L25.5 21.5 Z"
              fill={`url(#${gradId})`}
              stroke={stroke}
              strokeWidth="1.3"
              strokeLinejoin="round"
            />
            <path d="M25.5 21.5 L31.5 13.5 C32.5 14.8 31.2 18.8 28.5 20.8 C27.2 21.6 26.2 21.8 25.5 21.5 Z" fill={cavity} stroke={stroke} strokeWidth="1" />
            <path d="M10.5 15.6 L26 15.6" stroke={highlight} strokeWidth="1.3" strokeLinecap="round" opacity="0.75" />
          </g>
        );

      case 'paccheri':
        return (
          <g transform="rotate(-22 18 18)">
            <path
              d="M7 8.5 L24 8.5 C28 8.5 30.5 12.5 30.5 18 C30.5 23.5 28 27.5 24 27.5 L7 27.5 C4.2 27.5 3 23.5 3 18 C3 12.5 4.2 8.5 7 8.5 Z"
              fill={`url(#${gradId})`}
              stroke={stroke}
              strokeWidth="1.35"
            />
            <ellipse cx="24.5" cy="18" rx="4.6" ry="9.2" fill={cavity} stroke={stroke} strokeWidth="1.25" />
            <ellipse cx="25" cy="18" rx="2.6" ry="6.2" fill="#120a03" />
            <path d="M7.5 12.5 C12 11.8 16 11.8 19.5 12.5" stroke={highlight} strokeWidth="1.5" strokeLinecap="round" opacity="0.7" />
          </g>
        );

      case 'mezze_maniche':
        return (
          <g transform="rotate(-24 18 18)">
            <path
              d="M10 10 L23 10 C26.5 10 28.5 13.5 28.5 18 C28.5 22.5 26.5 26 23 26 L10 26 C7.5 26 6 22.5 6 18 C6 13.5 7.5 10 10 10 Z"
              fill={`url(#${gradId})`}
              stroke={stroke}
              strokeWidth="1.35"
            />
            <ellipse cx="23.5" cy="18" rx="3.8" ry="7.8" fill={cavity} stroke={stroke} strokeWidth="1.2" />
            <ellipse cx="23.9" cy="18" rx="2" ry="4.8" fill="#120a03" />
            <line x1="8" y1="13.2" x2="19.5" y2="13.2" stroke={ridge} strokeWidth="1.05" strokeLinecap="round" />
            <line x1="7" y1="16.3" x2="19" y2="16.3" stroke={ridge} strokeWidth="1.05" strokeLinecap="round" />
            <line x1="7" y1="19.7" x2="19" y2="19.7" stroke={ridge} strokeWidth="1.05" strokeLinecap="round" />
            <line x1="8" y1="22.8" x2="19.5" y2="22.8" stroke={ridge} strokeWidth="1.05" strokeLinecap="round" />
          </g>
        );

      case 'cavatappi':
        return (
          <g>
            <path
              d="M9 27 C5 23 7 17 14 16 C21 15 24 11 19 8 C14 5 11 10 16 12"
              fill="none"
              stroke={stroke}
              strokeWidth="6.8"
              strokeLinecap="round"
            />
            <path
              d="M9 27 C5 23 7 17 14 16 C21 15 24 11 19 8 C14 5 11 10 16 12"
              fill="none"
              stroke={`url(#${gradId})`}
              strokeWidth="4.6"
              strokeLinecap="round"
            />
            <path
              d="M27 9 C31 13 29 19 22 20 C15 21 12 25 17 28 C21 30.5 25 27 23 24"
              fill="none"
              stroke={stroke}
              strokeWidth="6.8"
              strokeLinecap="round"
            />
            <path
              d="M27 9 C31 13 29 19 22 20 C15 21 12 25 17 28 C21 30.5 25 27 23 24"
              fill="none"
              stroke={`url(#${gradId})`}
              strokeWidth="4.6"
              strokeLinecap="round"
            />
            <path
              d="M8 25.5 C7 21 11 17.5 18 17.5 C24 17.5 28 14 27 10"
              fill="none"
              stroke={ridge}
              strokeWidth="1"
              strokeDasharray="2 2.2"
            />
            <circle cx="9" cy="27" r="1.6" fill={cavity} />
            <circle cx="27" cy="9" r="1.6" fill={cavity} />
          </g>
        );

      case 'fusilli':
        return (
          <g transform="rotate(-35 18 18)">
            {[7, 13, 19, 25].map((x, idx) => (
              <g key={x}>
                <path
                  d={`M${x} 11.5 C${x + 2.8} 11.5 ${x + 3.6} 24.5 ${x + 6} 24.5 C${x + 3.2} 24.5 ${x + 2.4} 11.5 ${x} 11.5 Z`}
                  fill={`url(#${darkGradId})`}
                  stroke={ridge}
                  strokeWidth="0.8"
                />
                <path
                  d={`M${x - 1} 23.5 C${x + 1.8} 23.5 ${x + 2.5} 12 ${x + 5.2} 12 C${x + 7} 12 ${x + 6} 24 ${x + 3.2} 24 C${x + 1.2} 24 ${x + 0.5} 23.5 ${x - 1} 23.5 Z`}
                  fill={idx % 2 === 0 ? `url(#${gradId})` : highlight}
                  stroke={stroke}
                  strokeWidth="1.1"
                  strokeLinejoin="round"
                />
              </g>
            ))}
          </g>
        );

      case 'gemelli':
        return (
          <g transform="rotate(-36 18 18)">
            <path
              d="M4.5 15 C8 12 11 24 15 21 C19 18 22 12 26 15 C28.5 17 30 21 31.5 19"
              fill="none"
              stroke={stroke}
              strokeWidth="5.4"
              strokeLinecap="round"
            />
            <path
              d="M4.5 15 C8 12 11 24 15 21 C19 18 22 12 26 15 C28.5 17 30 21 31.5 19"
              fill="none"
              stroke={`url(#${darkGradId})`}
              strokeWidth="3.4"
              strokeLinecap="round"
            />
            <path
              d="M4.5 21 C8 24 11 12 15 15 C19 18 22 24 26 21 C28.5 19 30 15 31.5 17"
              fill="none"
              stroke={stroke}
              strokeWidth="5.4"
              strokeLinecap="round"
            />
            <path
              d="M4.5 21 C8 24 11 12 15 15 C19 18 22 24 26 21 C28.5 19 30 15 31.5 17"
              fill="none"
              stroke={`url(#${gradId})`}
              strokeWidth="3.4"
              strokeLinecap="round"
            />
          </g>
        );

      case 'trofie':
        return (
          <g transform="rotate(-38 18 18)">
            <path
              d="M3.5 18 C7 14 12 12.5 18 12.8 C24 13.1 29 15 32.5 18 C29 21 24 22.8 18 23.2 C12 23.5 7 22 3.5 18 Z"
              fill={`url(#${gradId})`}
              stroke={stroke}
              strokeWidth="1.25"
            />
            <path d="M9.5 14.5 C11.5 17 12 19.5 13.5 22.5" stroke={ridge} strokeWidth="1.2" fill="none" strokeLinecap="round" />
            <path d="M15 13.3 C17 16.5 17.8 19.5 19.5 22.8" stroke={ridge} strokeWidth="1.2" fill="none" strokeLinecap="round" />
            <path d="M21 13.8 C23 16.8 23.8 19.2 25.2 21.8" stroke={ridge} strokeWidth="1.2" fill="none" strokeLinecap="round" />
            <path d="M26.5 15.4 C27.8 17.4 28.4 18.8 29.2 20.3" stroke={ridge} strokeWidth="1.1" fill="none" strokeLinecap="round" />
          </g>
        );

      case 'casarecce':
        return (
          <g transform="rotate(-34 18 18)">
            <path
              d="M5 14.5 C12 12.8 22 12.8 30 14.5 L30 22 C22 23.5 12 23.5 5 22 Z"
              fill={`url(#${gradId})`}
              stroke={stroke}
              strokeWidth="1.3"
              strokeLinejoin="round"
            />
            <path d="M6 17.2 C13 15.8 22 15.8 29 17.2" stroke={cavity} strokeWidth="1.6" fill="none" strokeLinecap="round" />
            <path d="M6 19.8 C13 21.2 22 21.2 29 19.8" stroke={highlight} strokeWidth="1.1" fill="none" strokeLinecap="round" opacity="0.8" />
            {/* S-scroll end cap */}
            <path d="M29.5 14.8 C32 15.5 31.8 18 29.5 18.2 C27.5 18.4 27.5 21 29.8 21.8" fill="none" stroke={stroke} strokeWidth="1.4" strokeLinecap="round" />
          </g>
        );

      case 'strozzapreti':
        return (
          <g transform="rotate(-34 18 18)">
            <path
              d="M3.5 17.5 C7 13 13 13 18 14.5 C23 16 29 14 32.5 17.5 C29 22 23 22 18 20.5 C13 19 7 22 3.5 17.5 Z"
              fill={`url(#${gradId})`}
              stroke={stroke}
              strokeWidth="1.3"
            />
            <path d="M8 15.5 C12 19 16 19.5 21 16.5" stroke={cavity} strokeWidth="1.35" fill="none" strokeLinecap="round" />
            <path d="M16 15.2 C20 19.2 24 20 28.5 16.5" stroke={ridge} strokeWidth="1.2" fill="none" strokeLinecap="round" />
          </g>
        );

      case 'spaghetti':
        return (
          <g fill="none" strokeLinecap="round">
            <path d="M5 27 C12 19 20 15 30 7" stroke={stroke} strokeWidth="2.1" />
            <path d="M7 30 C15 21 23 17 32 10" stroke={`url(#${gradId})`} strokeWidth="2.1" />
            <path d="M4 22 C11 15 18 11 26 5" stroke={`url(#${gradId})`} strokeWidth="2" />
            <path d="M11 31 C19 24 25 20 32 14.5" stroke={stroke} strokeWidth="1.9" />
          </g>
        );

      case 'bucatini':
        return (
          <g fill="none" strokeLinecap="round">
            <path d="M5 25 C12 18 19 15 26 9" stroke={stroke} strokeWidth="3.8" />
            <path d="M5 25 C12 18 19 15 26 9" stroke={`url(#${gradId})`} strokeWidth="2.2" />
            <path d="M9 29.5 C16 22.5 23 19.5 30 13.5" stroke={stroke} strokeWidth="3.8" />
            <path d="M9 29.5 C16 22.5 23 19.5 30 13.5" stroke={`url(#${gradId})`} strokeWidth="2.2" />
            {/* Pierced hollow centers (buco) */}
            <circle cx="26.5" cy="8.6" r="1.9" fill={`url(#${gradId})`} stroke={stroke} strokeWidth="0.9" />
            <circle cx="26.5" cy="8.6" r="0.85" fill={cavity} />
            <circle cx="30.4" cy="13.2" r="1.9" fill={`url(#${gradId})`} stroke={stroke} strokeWidth="0.9" />
            <circle cx="30.4" cy="13.2" r="0.85" fill={cavity} />
          </g>
        );

      case 'capellini':
        return (
          <g fill="none" strokeLinecap="round">
            <path d="M4 24 C10 15 20 11 31 6" stroke={highlight} strokeWidth="1.05" />
            <path d="M5 26.5 C12 17 21 13 32 8.5" stroke={stroke} strokeWidth="1.05" />
            <path d="M6.5 28.8 C14 19.5 22 15.5 32.5 11.2" stroke={highlight} strokeWidth="1.05" />
            <path d="M8.5 30.8 C16 22 24 18 32 14" stroke={stroke} strokeWidth="1.05" />
            <path d="M4 21 C10 13 18 9 27 5" stroke={stroke} strokeWidth="1" opacity="0.8" />
            <path d="M11.5 31.8 C19 24.5 26 21 32 17.5" stroke={highlight} strokeWidth="1" opacity="0.85" />
          </g>
        );

      case 'linguine':
        return (
          <g>
            <path d="M4 24 C12 16 20 13 28 6 L30.5 8.5 C22.5 15.5 14.5 18.5 6.5 26.5 Z" fill={`url(#${gradId})`} stroke={stroke} strokeWidth="1" />
            <path d="M7.5 28.5 C15.5 20.5 23.5 17.5 31.5 10.5 L33.5 12.8 C25.5 19.8 17.5 22.8 9.5 30.8 Z" fill={`url(#${darkGradId})`} stroke={stroke} strokeWidth="1" />
            <path d="M5.5 24.5 C13 17 20.5 14 28.5 7.5" stroke={highlight} strokeWidth="0.9" fill="none" opacity="0.75" />
          </g>
        );

      case 'tagliatelle':
        return (
          <g>
            <ellipse cx="18" cy="19" rx="12.5" ry="8.5" fill="none" stroke={stroke} strokeWidth="3.4" />
            <ellipse cx="18" cy="19" rx="12.5" ry="8.5" fill="none" stroke={`url(#${darkGradId})`} strokeWidth="2" />
            <ellipse cx="18" cy="17.5" rx="9.5" ry="6.5" fill="none" stroke={stroke} strokeWidth="3.2" />
            <ellipse cx="18" cy="17.5" rx="9.5" ry="6.5" fill="none" stroke={`url(#${gradId})`} strokeWidth="1.9" />
            <path d="M11 16 C14 11 23 11 25 16.5 C26.5 20.5 20 23.5 15 21.5 C12 20.2 13 16 17.5 16" fill="none" stroke={stroke} strokeWidth="3" strokeLinecap="round" />
            <path d="M11 16 C14 11 23 11 25 16.5 C26.5 20.5 20 23.5 15 21.5 C12 20.2 13 16 17.5 16" fill="none" stroke={highlight} strokeWidth="1.6" strokeLinecap="round" />
          </g>
        );

      case 'pappardelle':
        return (
          <g>
            <path
              d="M5 24 C8 12 14 10 18 17 C22 24 28 22 31 10 L32.5 17 C29 29 22 30 17.5 22.5 C13.5 16 8.5 18 6.5 29 Z"
              fill={`url(#${gradId})`}
              stroke={stroke}
              strokeWidth="1.3"
              strokeLinejoin="round"
            />
            <path
              d="M7 22 C10 14 14 13 17.5 18.5"
              fill="none"
              stroke={highlight}
              strokeWidth="1.2"
              strokeLinecap="round"
              opacity="0.75"
            />
          </g>
        );

      case 'mafaldine':
        return (
          <g transform="rotate(-32 18 18)">
            <path
              d="M4 13 Q6 10.5 8 13 T12 13 T16 13 T20 13 T24 13 T28 13 T32 13 L32 23 Q30 25.5 28 23 T24 23 T20 23 T16 23 T12 23 T8 23 T4 23 Z"
              fill={`url(#${gradId})`}
              stroke={stroke}
              strokeWidth="1.25"
              strokeLinejoin="round"
            />
            <line x1="6" y1="18" x2="30" y2="18" stroke={highlight} strokeWidth="1.2" opacity="0.65" />
            <line x1="6" y1="15.3" x2="30" y2="15.3" stroke={ridge} strokeWidth="0.8" opacity="0.7" />
            <line x1="6" y1="20.7" x2="30" y2="20.7" stroke={ridge} strokeWidth="0.8" opacity="0.7" />
          </g>
        );

      case 'conchiglie':
        return (
          <g>
            <path
              d="M6 20 C6 11.5 12 7 18.5 7 C25.5 7 30.5 12 30.5 19 C30.5 25.5 25 29 18 29 C11.5 29 6 25.5 6 20 Z"
              fill={`url(#${gradId})`}
              stroke={stroke}
              strokeWidth="1.3"
            />
            {/* Shell cavity opening */}
            <path
              d="M10.5 22.5 C13.5 19.5 22.5 19.5 25.8 22.5 C23.5 26 13 26.2 10.5 22.5 Z"
              fill={cavity}
              stroke={stroke}
              strokeWidth="1.1"
            />
            {/* Fanning shell ridges */}
            <path d="M18.2 7.5 L18.2 19.2" stroke={ridge} strokeWidth="1.05" />
            <path d="M13.5 8.5 C14.8 12.5 15.5 16 15.5 19.5" stroke={ridge} strokeWidth="1.05" fill="none" />
            <path d="M23 8.5 C21.8 12.5 21 16 21 19.5" stroke={ridge} strokeWidth="1.05" fill="none" />
            <path d="M9.5 12.2 C11.5 15 12.8 17.5 13.2 20" stroke={ridge} strokeWidth="1" fill="none" />
            <path d="M27 12.2 C25 15 23.8 17.5 23.3 20" stroke={ridge} strokeWidth="1" fill="none" />
          </g>
        );

      case 'orecchiette':
        return (
          <g>
            <ellipse cx="18" cy="19" rx="12.5" ry="10.5" fill={`url(#${gradId})`} stroke={stroke} strokeWidth="1.4" />
            <ellipse cx="18" cy="18.5" rx="8.2" ry="6.5" fill={`url(#${darkGradId})`} stroke={ridge} strokeWidth="1.1" />
            <ellipse cx="18" cy="19.2" rx="4.8" ry="3.6" fill={cavity} opacity="0.72" />
            <path d="M9 15.5 C11.5 11.5 24.5 11.5 27 15.5" fill="none" stroke={highlight} strokeWidth="1.3" strokeLinecap="round" opacity="0.8" />
          </g>
        );

      case 'farfalle':
        return (
          <g>
            <path
              d="M5 10 L7.5 12.5 L5 15 L7.5 18 L5 21 L7.5 23.5 L5 26 L16 20.5 L16 15.5 Z"
              fill={`url(#${gradId})`}
              stroke={stroke}
              strokeWidth="1.25"
              strokeLinejoin="round"
            />
            <path
              d="M31 10 L28.5 12.5 L31 15 L28.5 18 L31 21 L28.5 23.5 L31 26 L20 20.5 L20 15.5 Z"
              fill={`url(#${gradId})`}
              stroke={stroke}
              strokeWidth="1.25"
              strokeLinejoin="round"
            />
            <rect x="15.5" y="14.5" width="5" height="7" rx="1.8" fill={`url(#${darkGradId})`} stroke={stroke} strokeWidth="1.2" />
            <line x1="18" y1="15" x2="18" y2="21" stroke={ridge} strokeWidth="1" />
          </g>
        );

      case 'radiatori':
        return (
          <g>
            <rect x="14.5" y="7" width="7" height="22" rx="2" fill={`url(#${darkGradId})`} stroke={stroke} strokeWidth="1.1" />
            {[9, 13.5, 18, 22.5, 27].map((y) => (
              <path
                key={y}
                d={`M7 ${y} Q10 ${y - 2} 13 ${y} T18 ${y} T23 ${y} T29 ${y}`}
                fill="none"
                stroke={stroke}
                strokeWidth="2.8"
                strokeLinecap="round"
              />
            ))}
            {[9, 13.5, 18, 22.5, 27].map((y) => (
              <path
                key={`hi-${y}`}
                d={`M7.5 ${y} Q10 ${y - 1.8} 13 ${y} T18 ${y} T23 ${y} T28.5 ${y}`}
                fill="none"
                stroke={`url(#${gradId})`}
                strokeWidth="1.4"
                strokeLinecap="round"
              />
            ))}
          </g>
        );

      case 'campanelle':
        return (
          <g>
            <path
              d="M14 29 C14.5 23 13 18 7.5 13 C10 10 12 11.5 14.5 9 C17 6.5 19 6.5 21.5 9 C24 11.5 26 10 28.5 13 C23 18 21.5 23 22 29 C20 30.5 16 30.5 14 29 Z"
              fill={`url(#${gradId})`}
              stroke={stroke}
              strokeWidth="1.3"
              strokeLinejoin="round"
            />
            <ellipse cx="18" cy="12" rx="7.5" ry="2.6" fill={cavity} stroke={stroke} strokeWidth="1" />
            <path d="M15.5 14.5 C16.5 19.5 16.5 24 16.5 28.5" stroke={ridge} strokeWidth="1.1" fill="none" />
            <path d="M20.5 14.5 C19.5 19.5 19.5 24 19.5 28.5" stroke={ridge} strokeWidth="1.1" fill="none" />
          </g>
        );

      case 'creste_di_gallo':
        return (
          <g>
            {/* Scalloped rooster-comb crest along outer arc */}
            <path
              d="M8 22 C6 15 10 8 18 8 C26 8 30 15 28 22 L25 22 L27 18 L24 15 L25 11 L21 11 L18 7.5 L15 11 L11 11 L12 15 L9 18 L11 22 Z"
              fill={highlight}
              stroke={stroke}
              strokeWidth="1.1"
              strokeLinejoin="round"
            />
            {/* Curved macaroni body */}
            <path
              d="M10 26 C8.5 18 12.5 13 18 13 C23.5 13 27.5 18 26 26 L21.5 25 C22 20.5 20.5 18 18 18 C15.5 18 14 20.5 14.5 25 Z"
              fill={`url(#${gradId})`}
              stroke={stroke}
              strokeWidth="1.3"
              strokeLinejoin="round"
            />
            <ellipse cx="12.2" cy="25.5" rx="2.2" ry="1.3" fill={cavity} />
            <ellipse cx="23.8" cy="25.5" rx="2.2" ry="1.3" fill={cavity} />
          </g>
        );

      case 'vesuvio':
        return (
          <g>
            {/* Tapered volcano spiral cone */}
            <path d="M7 27 C7 24 29 24 29 27 C29 29.5 7 29.5 7 27 Z" fill={`url(#${darkGradId})`} stroke={stroke} strokeWidth="1.25" />
            <path d="M9.5 22.2 C9.5 19.6 26.5 19.6 26.5 22.2 C26.5 24.6 9.5 24.6 9.5 22.2 Z" fill={`url(#${gradId})`} stroke={stroke} strokeWidth="1.25" />
            <path d="M12 17.5 C12 15.2 24 15.2 24 17.5 C24 19.6 12 19.6 12 17.5 Z" fill={`url(#${darkGradId})`} stroke={stroke} strokeWidth="1.25" />
            <path d="M14.2 13 C14.2 11 21.8 11 21.8 13 C21.8 14.8 14.2 14.8 14.2 13 Z" fill={`url(#${gradId})`} stroke={stroke} strokeWidth="1.2" />
            <ellipse cx="18" cy="9.2" rx="2.6" ry="1.4" fill={cavity} stroke={stroke} strokeWidth="1.2" />
          </g>
        );

      case 'lorighittas':
        return (
          <g>
            {/* Sardinian double-braided ring */}
            <ellipse cx="18" cy="18" rx="11" ry="12.5" fill="none" stroke={stroke} strokeWidth="4.6" />
            <ellipse cx="18" cy="18" rx="11" ry="12.5" fill="none" stroke={`url(#${gradId})`} strokeWidth="2.8" />
            <ellipse
              cx="18"
              cy="18"
              rx="11"
              ry="12.5"
              fill="none"
              stroke={ridge}
              strokeWidth="1.4"
              strokeDasharray="3 2.6"
            />
            <ellipse
              cx="18"
              cy="18"
              rx="8.5"
              ry="10"
              fill="none"
              stroke={highlight}
              strokeWidth="0.9"
              strokeDasharray="2.5 3.1"
              opacity="0.85"
            />
          </g>
        );

      case 'fiori':
        return (
          <g>
            {[0, 60, 120, 180, 240, 300].map((deg) => (
              <ellipse
                key={deg}
                cx="18"
                cy="10.2"
                rx="3.6"
                ry="5.4"
                fill={`url(#${gradId})`}
                stroke={stroke}
                strokeWidth="1.15"
                transform={`rotate(${deg} 18 18)`}
              />
            ))}
            <circle cx="18" cy="18" r="4.2" fill={`url(#${darkGradId})`} stroke={stroke} strokeWidth="1.2" />
            <circle cx="18" cy="18" r="2" fill={cavity} />
          </g>
        );

      case 'sagne_ncannulate':
        return (
          <g transform="rotate(-34 18 18)">
            {/* Corkscrew-twisted wide ribbon */}
            <path
              d="M4 15 C7 11 10 25 13 21 C16 17 19 11 22 15 C25 19 28 25 32 19"
              fill="none"
              stroke={stroke}
              strokeWidth="6.2"
              strokeLinecap="round"
            />
            <path
              d="M4 15 C7 11 10 25 13 21 C16 17 19 11 22 15 C25 19 28 25 32 19"
              fill="none"
              stroke={`url(#${gradId})`}
              strokeWidth="4.2"
              strokeLinecap="round"
            />
            <path
              d="M5.5 14.5 C8.5 13 11.5 23 14.5 20.5 C17.5 18 20.5 13 23.5 16.5 C26.5 20 29 22.5 31 19.5"
              fill="none"
              stroke={ridge}
              strokeWidth="1.1"
            />
          </g>
        );

      case 'cavatelli':
        return (
          <g transform="rotate(-22 18 18)">
            <path
              d="M6.5 18 C6.5 12 11.5 10 18 10 C24.5 10 29.5 12 29.5 18 C29.5 24 24.5 26 18 26 C11.5 26 6.5 24 6.5 18 Z"
              fill={`url(#${gradId})`}
              stroke={stroke}
              strokeWidth="1.35"
            />
            {/* Deep inner thumb-rolled pod cavity */}
            <path
              d="M10 18.2 C13 15.2 23 15.2 26 18.2 C23 21 13 21 10 18.2 Z"
              fill={cavity}
              stroke={ridge}
              strokeWidth="1"
            />
            <line x1="13" y1="10.8" x2="13" y2="14.2" stroke={ridge} strokeWidth="1" strokeLinecap="round" />
            <line x1="18" y1="10.4" x2="18" y2="13.8" stroke={ridge} strokeWidth="1" strokeLinecap="round" />
            <line x1="23" y1="10.8" x2="23" y2="14.2" stroke={ridge} strokeWidth="1" strokeLinecap="round" />
          </g>
        );

      case 'gnocchi':
        return (
          <g transform="rotate(-18 18 18)">
            <rect
              x="6.5"
              y="10.5"
              width="23"
              height="15"
              rx="7.5"
              fill={`url(#${gradId})`}
              stroke={stroke}
              strokeWidth="1.35"
            />
            {[11.5, 14.8, 18, 21.2, 24.5].map((x) => (
              <path
                key={x}
                d={`M${x} 11.5 C${x - 1.2} 15.5 ${x - 1.2} 20.5 ${x} 24.5`}
                stroke={ridge}
                strokeWidth="1.15"
                fill="none"
                strokeLinecap="round"
              />
            ))}
          </g>
        );

      case 'tortellini':
        return (
          <g>
            {/* Plump folded ring body */}
            <path
              d="M18 7.5 C10 7.5 6 13.5 7 20.5 C7.8 25.8 13 28.5 18 26.5 C23 28.5 28.2 25.8 29 20.5 C30 13.5 26 7.5 18 7.5 Z"
              fill={`url(#${gradId})`}
              stroke={stroke}
              strokeWidth="1.35"
              strokeLinejoin="round"
            />
            {/* Central navel pocket */}
            <ellipse cx="18" cy="18" rx="4.2" ry="3.5" fill={cavity} stroke={ridge} strokeWidth="1.1" />
            {/* Overlapping folded tips at bottom */}
            <path d="M12.5 23.5 C15.5 22 20.5 22 23.5 23.5" fill="none" stroke={ridge} strokeWidth="1.2" strokeLinecap="round" />
            <path d="M11.5 12 C14.5 9.8 21.5 9.8 24.5 12" fill="none" stroke={highlight} strokeWidth="1.2" strokeLinecap="round" opacity="0.75" />
          </g>
        );

      case 'orzo':
        return (
          <g>
            <ellipse cx="11.5" cy="12" rx="4.6" ry="2.1" transform="rotate(-32 11.5 12)" fill={`url(#${gradId})`} stroke={stroke} strokeWidth="1.1" />
            <ellipse cx="23.5" cy="11.5" rx="4.6" ry="2.1" transform="rotate(24 23.5 11.5)" fill={`url(#${gradId})`} stroke={stroke} strokeWidth="1.1" />
            <ellipse cx="18" cy="18.5" rx="4.8" ry="2.2" transform="rotate(-12 18 18.5)" fill={highlight} stroke={stroke} strokeWidth="1.15" />
            <ellipse cx="11" cy="24.5" rx="4.6" ry="2.1" transform="rotate(28 11 24.5)" fill={`url(#${darkGradId})`} stroke={stroke} strokeWidth="1.1" />
            <ellipse cx="24.5" cy="24" rx="4.6" ry="2.1" transform="rotate(-26 24.5 24)" fill={`url(#${gradId})`} stroke={stroke} strokeWidth="1.1" />
          </g>
        );
    }
  };

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 36 36"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={`shrink-0 ${className}`}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor={active ? '#fae08c' : '#ecc566'} />
          <stop offset="55%" stopColor={active ? '#e8b84b' : '#d49d35'} />
          <stop offset="100%" stopColor={active ? '#c48921' : '#a8741b'} />
        </linearGradient>
        <linearGradient id={darkGradId} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor={active ? '#d8a33a' : '#be8a27'} />
          <stop offset="100%" stopColor={active ? '#9e6c16' : '#855710'} />
        </linearGradient>
      </defs>
      {renderShape()}
    </svg>
  );
};
