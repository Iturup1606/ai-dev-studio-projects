import React from 'react';
import NavIcon from './NavIcon';
import { HelpButton } from './InfoTooltip';

export default function TabTitleRow({ icon, titleImg, title, helpId, helpTitle, children }) {
  return (
    <div className="tab-title-row">
      <h2 className="tab-title" style={{ margin: 0 }}>
        {titleImg ? (
          <span className="tab-title__icon-wrap">
            <NavIcon src={titleImg} alt="" className="tab-title__icon" />
          </span>
        ) : icon ? (
          <span className="tab-title__emoji">{icon}</span>
        ) : null}
        <span className="tab-title__text">{title}</span>
      </h2>
      {helpId ? (
        <HelpButton helpId={helpId} title={helpTitle || title}>{children}</HelpButton>
      ) : null}
    </div>
  );
}
