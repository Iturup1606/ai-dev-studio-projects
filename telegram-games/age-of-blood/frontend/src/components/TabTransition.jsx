import React from 'react';

export default function TabTransition({ tabKey, children }) {
  return (
    <div key={tabKey} className="tab-transition">
      {children}
    </div>
  );
}
