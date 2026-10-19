import React from 'react'
const Box = ({ children, name }) => <div data-chart={name}>{typeof children === 'function' ? null : children}</div>
export const ResponsiveContainer = ({ children }) => <div data-chart="rc">{children}</div>
export const AreaChart = ({ data }) => <div data-chart="area" data-points={data ? data.length : 0} />
export const Area = () => null, XAxis = () => null, YAxis = () => null, CartesianGrid = () => null, Tooltip = () => null
