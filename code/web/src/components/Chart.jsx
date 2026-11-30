import Highcharts from 'highcharts'
import HighchartsReact from 'highcharts-react-official'

export const COLORS = { amber: '#f5a524', coral: '#e5534b', lilac: '#8a90d6', teal: '#3cc8b4', grey: '#6f7891', white: '#e6e8ef' }

Highcharts.setOptions({
  colors: [COLORS.amber, COLORS.lilac, COLORS.coral, COLORS.teal, COLORS.grey],
  chart: {
    backgroundColor: 'transparent',
    style: { fontFamily: 'Inter, sans-serif' },
    spacing: [12, 6, 8, 2],
    animation: { duration: 400 },
  },
  title: { text: undefined },
  credits: { enabled: false },
  legend: {
    itemStyle: { color: '#98a0b6', fontWeight: '400', fontSize: '11px' },
    itemHoverStyle: { color: '#e6e8ef' },
    itemHiddenStyle: { color: '#3d4459' },
    align: 'right', verticalAlign: 'top', symbolRadius: 2,
  },
  xAxis: {
    lineColor: '#3d4459', tickColor: '#3d4459', gridLineColor: 'rgba(255,255,255,.05)',
    labels: { style: { color: '#6f7891', fontSize: '10px' } },
    title: { style: { color: '#6f7891', fontSize: '10px', fontWeight: '400' } },
  },
  yAxis: {
    gridLineColor: 'rgba(255,255,255,.06)', lineColor: '#3d4459',
    labels: { style: { color: '#6f7891', fontSize: '10px' } },
    title: { style: { color: '#6f7891', fontSize: '10px', fontWeight: '400' } },
  },
  tooltip: {
    backgroundColor: '#12141cf0', borderColor: '#3d4459', borderRadius: 6,
    style: { color: '#e6e8ef', fontSize: '11px' }, valueDecimals: 3,
  },
  plotOptions: {
    series: { animation: { duration: 500 }, marker: { radius: 3, symbol: 'circle' } },
    line: { lineWidth: 1.6 },
    column: { borderWidth: 0, borderRadius: 2 },
  },
  accessibility: { enabled: false },
})

export default function Chart({ options, height = 260 }) {
  const opts = { ...options, chart: { height, ...(options.chart || {}) } }
  return <HighchartsReact highcharts={Highcharts} options={opts} />
}
