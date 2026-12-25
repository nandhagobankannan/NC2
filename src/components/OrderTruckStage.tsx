import React from 'react';

export const OrderTruckStage: React.FC = () => (
  <span className="nc-order-truck-stage" aria-hidden="true">
    <span className="nc-order-truck-mover">
      <span className="nc-truck-smoke-wrap">
        <span className="nc-truck-smoke" />
        <span className="nc-truck-smoke" />
        <span className="nc-truck-smoke" />
      </span>
      <svg
        className="nc-order-truck-svg"
        viewBox="0 0 28 18"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
      >
        <rect x="1.5" y="6.8" width="2" height="1.6" rx="0.5" fill="currentColor" opacity="0.85" />
        <rect x="3" y="2.5" width="14" height="9.8" rx="1.6" fill="currentColor" />
        <rect
          className="nc-order-truck-stripe"
          x="4.5"
          y="5.6"
          width="11"
          height="1.5"
          rx="0.6"
          fill="#FAF7FC"
          opacity="0.65"
        />
        <path
          d="M17 5.6H21.2C21.8 5.6 22.35 5.95 22.62 6.48L24.2 9.5C24.33 9.75 24.4 10.03 24.4 10.31V11.3C24.4 11.85 23.95 12.3 23.4 12.3H17V5.6Z"
          fill="currentColor"
        />
        <path
          className="nc-order-truck-window"
          d="M18.4 6.9H21C21.35 6.9 21.66 7.1 21.82 7.4L22.9 9.4H18.4V6.9Z"
          fill="#FAF7FC"
          opacity="0.85"
        />
        <circle cx="8.2" cy="13.1" r="2.5" fill="#1B1224" />
        <circle cx="8.2" cy="13.1" r="1.05" fill="#E3C17D" />
        <circle cx="20.4" cy="13.1" r="2.5" fill="#1B1224" />
        <circle cx="20.4" cy="13.1" r="1.05" fill="#E3C17D" />
      </svg>
    </span>
  </span>
);
