import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useApp } from '../context/AppContext';
import client from '../api/client';
import EChartWrapper from '../components/EChartWrapper';
import {
  GitCompare, ArrowRight, TrendingUp, TrendingDown, RefreshCw, BarChart2,
  Layers, PieChart, Users, Download, Search, ChevronLeft, ChevronRight,
  ArrowUpDown, X, ChevronDown, Check, FileSpreadsheet
} from 'lucide-react';
import AnimatedCounter from '../components/AnimatedCounter';
import * as XLSX from 'xlsx';

const MONTHS_ORDER = [
  'April', 'May', 'June', 'July', 'August', 'September',
  'October', 'November', 'December', 'January', 'February', 'March'
];

const Comparison = () => {
  const { financialYears, selectedModule } = useApp();
  const [year1, setYear1] = useState('');
  const [year2, setYear2] = useState('');
  const [comparisonData, setComparisonData] = useState(null);
  const [performers, setPerformers] = useState({ growth: [], decline: [] });
  const [loading, setLoading] = useState(false);

  // ── PRO Comparison Table State ──
  const [proSearch, setProSearch] = useState('');
  const [selectedProIds, setSelectedProIds] = useState([]); // empty means All PROs
  const [proDropdownOpen, setProDropdownOpen] = useState(false);
  const [proFilterSearch, setProFilterSearch] = useState('');
  const proDropdownRef = useRef(null);
  const [proSortField, setProSortField] = useState('total2'); // 'total2', 'total1', 'diff', 'growth', 'name', 'rank'
  const [proSortAsc, setProSortAsc] = useState(false);
  const [proPage, setProPage] = useState(1);
  const [proPageSize, setProPageSize] = useState(15);
  const [tableViewMode, setTableViewMode] = useState('compYear'); // 'compYear', 'baseYear', 'monthlyGrowth', 'summary'
  const [categoryViewMode, setCategoryViewMode] = useState('compYear'); // 'compYear', 'baseYear', 'monthlyGrowth', 'summary'

  // Close PRO dropdown on outside click
  useEffect(() => {
    const handleClickOutside = (e) => {
      if (proDropdownRef.current && !proDropdownRef.current.contains(e.target)) {
        setProDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  useEffect(() => {
    const validYears = financialYears.filter(fy => fy._id !== 'all');
    if (validYears.length >= 2) {
      setYear1(validYears[1]._id);
      setYear2(validYears[0]._id);
    } else if (validYears.length === 1) {
      setYear1(validYears[0]._id);
      setYear2(validYears[0]._id);
    }
  }, [financialYears]);

  useEffect(() => {
    const fetchComparison = async () => {
      if (!year1 || !year2) return;
      setLoading(true);
      try {
        const modParam = selectedModule && selectedModule.code !== 'all' ? `&module=${selectedModule._id}` : '';
        const [compRes, rankings1Res, rankings2Res] = await Promise.all([
          client.get(`/api/analytics/comparison?year1=${year1}&year2=${year2}${modParam}`),
          client.get(`/api/analytics/rankings?financialYear=${year1}${modParam}`),
          client.get(`/api/analytics/rankings?financialYear=${year2}${modParam}`)
        ]);

        if (compRes.data.success) setComparisonData(compRes.data.data);

        if (rankings1Res.data.success && rankings2Res.data.success) {
          const list1 = rankings1Res.data.data.rankings || [];
          const list2 = rankings2Res.data.data.rankings || [];
          const diffList = [];
          const allProIds = new Set([...list1.map(p => p.proId), ...list2.map(p => p.proId)]);
          allProIds.forEach(pid => {
            const p1 = list1.find(p => p.proId === pid) || { total: 0, name: '' };
            const p2 = list2.find(p => p.proId === pid) || { total: 0, name: '' };
            const name = p2.name || p1.name;
            const prev = p1.total, curr = p2.total, diff = curr - prev;
            const pct = prev > 0 ? (diff / prev * 100) : (curr > 0 ? 100 : 0);
            diffList.push({ proId: pid, name, prev, curr, diff, pct: Math.round(pct * 100) / 100 });
          });
          const growth = [...diffList].filter(d => d.diff > 0).sort((a, b) => b.diff - a.diff).slice(0, 3);
          const decline = [...diffList].filter(d => d.diff < 0).sort((a, b) => a.diff - b.diff).slice(0, 3);
          setPerformers({ growth, decline });
        }
      } catch (err) {
        console.error('Failed to load comparison data', err);
      } finally {
        setLoading(false);
      }
    };
    fetchComparison();
  }, [year1, year2, selectedModule]);

  // ── Helper Functions for PRO Multi-Select ──
  const allPros = useMemo(() => {
    if (!comparisonData?.proMonthlyComparison) return [];
    return [...comparisonData.proMonthlyComparison].sort((a, b) => (a.name || '').localeCompare(b.name || ''));
  }, [comparisonData]);

  const dropdownFilteredPros = useMemo(() => {
    if (!proFilterSearch.trim()) return allPros;
    const q = proFilterSearch.toLowerCase();
    return allPros.filter(p =>
      (p.name && p.name.toLowerCase().includes(q)) ||
      (p.area && p.area.toLowerCase().includes(q))
    );
  }, [allPros, proFilterSearch]);

  const toggleProSelection = (id) => {
    setSelectedProIds(prev => {
      if (prev.includes(id)) {
        return prev.filter(x => x !== id);
      } else {
        return [...prev, id];
      }
    });
    setProPage(1);
  };

  const handleSelectAllPros = () => {
    if (selectedProIds.length === allPros.length) {
      setSelectedProIds([]);
    } else {
      setSelectedProIds(allPros.map(p => p.proId));
    }
    setProPage(1);
  };

  const handleClearProSelection = () => {
    setSelectedProIds([]);
    setProPage(1);
  };

  const months = comparisonData?.months || MONTHS_ORDER;

  // ── Filtered and Sorted PRO Comparison Rows ──
  const filteredProRows = useMemo(() => {
    if (!comparisonData?.proMonthlyComparison) return [];
    let list = [...comparisonData.proMonthlyComparison];

    // Filter by selected PROs
    if (selectedProIds.length > 0) {
      list = list.filter(r => selectedProIds.includes(r.proId));
    }

    // Search query
    if (proSearch.trim()) {
      const q = proSearch.toLowerCase();
      list = list.filter(r =>
        (r.name && r.name.toLowerCase().includes(q)) ||
        (r.area && r.area.toLowerCase().includes(q)) ||
        (r.designation && r.designation.toLowerCase().includes(q))
      );
    }

    // Sort
    list.sort((a, b) => {
      let valA = a[proSortField];
      let valB = b[proSortField];
      if (typeof valA === 'string') {
        valA = valA.toLowerCase();
        valB = (valB || '').toLowerCase();
        return proSortAsc ? valA.localeCompare(valB) : valB.localeCompare(valA);
      }
      valA = Number(valA || 0);
      valB = Number(valB || 0);
      return proSortAsc ? valA - valB : valB - valA;
    });

    return list;
  }, [comparisonData, selectedProIds, proSearch, proSortField, proSortAsc]);

  const totalPages = Math.ceil(filteredProRows.length / proPageSize) || 1;
  const paginatedProRows = useMemo(() => {
    const start = (proPage - 1) * proPageSize;
    return filteredProRows.slice(start, start + proPageSize);
  }, [filteredProRows, proPage, proPageSize]);

  // ── Export Comparison to Excel (Excludes Area, Designation, Status per instruction) ──
  const exportComparisonExcel = () => {
    if (!comparisonData || !filteredProRows.length) {
      alert('No comparison records to export.');
      return;
    }

    const year1Lbl = comparisonData.year1?.label || 'Base Year';
    const year2Lbl = comparisonData.year2?.label || 'Comp Year';

    const sheetData = filteredProRows.map(r => {
      const rowObj = {
        'Rank': r.rank,
        'PRO Name': r.name,
      };

      // Add month columns according to view mode
      months.forEach(m => {
        if (tableViewMode === 'baseYear') {
          rowObj[`${m.substring(0, 3)} (${year1Lbl})`] = r.monthlyAmounts1?.[m] || 0;
        } else if (tableViewMode === 'monthlyGrowth') {
          rowObj[`${m.substring(0, 3)} Growth %`] = `${r.monthlyGrowth?.[m] || 0}%`;
        } else {
          // Default compYear
          rowObj[`${m.substring(0, 3)} (${year2Lbl})`] = r.monthlyAmounts2?.[m] || 0;
        }
      });

      rowObj[`${year1Lbl} Total (₹)`] = r.total1 || 0;
      rowObj[`${year2Lbl} Total (₹)`] = r.total2 || 0;
      rowObj['Difference (₹)'] = r.diff || 0;
      rowObj['Growth (%)'] = `${r.growth || 0}%`;
      rowObj[`${year2Lbl} Monthly Avg (₹)`] = r.avg2 || 0;
      return rowObj;
    });

    // Add Totals row
    const totalsRow = {
      'Rank': 'TOTAL',
      'PRO Name': selectedProIds.length === 1
        ? (filteredProRows[0]?.name || 'PRO Officer')
        : selectedProIds.length > 1
          ? `Selected PROs (${filteredProRows.length})`
          : `All PROs (${filteredProRows.length})`,
    };

    months.forEach(m => {
      if (tableViewMode === 'baseYear') {
        totalsRow[`${m.substring(0, 3)} (${year1Lbl})`] = filteredProRows.reduce((sum, r) => sum + (r.monthlyAmounts1?.[m] || 0), 0);
      } else if (tableViewMode === 'monthlyGrowth') {
        const m1 = filteredProRows.reduce((sum, r) => sum + (r.monthlyAmounts1?.[m] || 0), 0);
        const m2 = filteredProRows.reduce((sum, r) => sum + (r.monthlyAmounts2?.[m] || 0), 0);
        const g = m1 > 0 ? Math.round(((m2 - m1) / m1 * 100) * 10) / 10 : (m2 > 0 ? 100 : 0);
        totalsRow[`${m.substring(0, 3)} Growth %`] = `${g}%`;
      } else {
        totalsRow[`${m.substring(0, 3)} (${year2Lbl})`] = filteredProRows.reduce((sum, r) => sum + (r.monthlyAmounts2?.[m] || 0), 0);
      }
    });

    const sumT1 = filteredProRows.reduce((sum, r) => sum + (r.total1 || 0), 0);
    const sumT2 = filteredProRows.reduce((sum, r) => sum + (r.total2 || 0), 0);
    const sumDiff = sumT2 - sumT1;
    const sumGrowth = sumT1 > 0 ? Math.round((sumDiff / sumT1 * 100) * 100) / 100 : 0;

    totalsRow[`${year1Lbl} Total (₹)`] = sumT1;
    totalsRow[`${year2Lbl} Total (₹)`] = sumT2;
    totalsRow['Difference (₹)'] = sumDiff;
    totalsRow['Growth (%)'] = `${sumGrowth}%`;
    totalsRow[`${year2Lbl} Monthly Avg (₹)`] = Math.round(sumT2 / 12);
    sheetData.push(totalsRow);

    const ws = XLSX.utils.json_to_sheet(sheetData);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'PRO Annual Comparison');

    const y1Clean = year1Lbl.replace(/[^a-zA-Z0-9_-]/g, '_');
    const y2Clean = year2Lbl.replace(/[^a-zA-Z0-9_-]/g, '_');
    const proSuffix = selectedProIds.length === 1
      ? `_${(filteredProRows[0]?.name || 'PRO').replace(/[^a-zA-Z0-9_-]/g, '_')}`
      : selectedProIds.length > 1
        ? `_${selectedProIds.length}_PROs`
        : '';
    XLSX.writeFile(wb, `PRO_Annual_Comparison_${y1Clean}_vs_${y2Clean}${proSuffix}.xlsx`);
  };

  // ── Export Category Comparison to Excel ──
  const exportCategoryExcel = () => {
    if (!comparisonData?.categoryComparison?.categories?.length) {
      alert('No category comparison records to export.');
      return;
    }

    const year1Lbl = comparisonData.year1?.label || 'Base Year';
    const year2Lbl = comparisonData.year2?.label || 'Comp Year';
    const cats = comparisonData.categoryComparison.categories;

    const sheetData = cats.map(cat => {
      const rowObj = {
        'Category Name': cat.name,
        'Code': cat.code
      };

      months.forEach(m => {
        if (categoryViewMode === 'baseYear') {
          rowObj[`${m.substring(0, 3)} (${year1Lbl})`] = cat.monthlyAmounts1?.[m] || 0;
        } else if (categoryViewMode === 'monthlyGrowth') {
          rowObj[`${m.substring(0, 3)} Growth %`] = `${cat.monthlyGrowth?.[m] || 0}%`;
        } else {
          rowObj[`${m.substring(0, 3)} (${year2Lbl})`] = cat.monthlyAmounts2?.[m] || 0;
        }
      });

      rowObj[`${year1Lbl} Total (₹)`] = cat.year1Val || 0;
      rowObj[`${year2Lbl} Total (₹)`] = cat.year2Val || 0;
      rowObj['Difference (₹)'] = cat.diff || 0;
      rowObj['Growth (%)'] = `${cat.growthPct || 0}%`;
      rowObj['Contribution Share (%)'] = `${cat.contributionPct || 0}%`;
      rowObj[`${year2Lbl} Monthly Avg (₹)`] = cat.avg2 || 0;
      return rowObj;
    });

    // Totals row
    const totalsRow = {
      'Category Name': 'TOTAL',
      'Code': 'ALL'
    };
    months.forEach(m => {
      if (categoryViewMode === 'baseYear') {
        totalsRow[`${m.substring(0, 3)} (${year1Lbl})`] = cats.reduce((sum, c) => sum + (c.monthlyAmounts1?.[m] || 0), 0);
      } else if (categoryViewMode === 'monthlyGrowth') {
        const m1 = cats.reduce((sum, c) => sum + (c.monthlyAmounts1?.[m] || 0), 0);
        const m2 = cats.reduce((sum, c) => sum + (c.monthlyAmounts2?.[m] || 0), 0);
        const g = m1 > 0 ? Math.round(((m2 - m1) / m1 * 100) * 10) / 10 : (m2 > 0 ? 100 : 0);
        totalsRow[`${m.substring(0, 3)} Growth %`] = `${g}%`;
      } else {
        totalsRow[`${m.substring(0, 3)} (${year2Lbl})`] = cats.reduce((sum, c) => sum + (c.monthlyAmounts2?.[m] || 0), 0);
      }
    });

    const sum1 = cats.reduce((sum, c) => sum + (c.year1Val || 0), 0);
    const sum2 = cats.reduce((sum, c) => sum + (c.year2Val || 0), 0);
    const diff = sum2 - sum1;
    const growth = sum1 > 0 ? Math.round((diff / sum1 * 100) * 100) / 100 : 0;

    totalsRow[`${year1Lbl} Total (₹)`] = sum1;
    totalsRow[`${year2Lbl} Total (₹)`] = sum2;
    totalsRow['Difference (₹)'] = diff;
    totalsRow['Growth (%)'] = `${growth}%`;
    totalsRow['Contribution Share (%)'] = '100%';
    totalsRow[`${year2Lbl} Monthly Avg (₹)`] = Math.round(sum2 / 12);
    sheetData.push(totalsRow);

    const ws = XLSX.utils.json_to_sheet(sheetData);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Category Annual Comparison');

    const y1Clean = year1Lbl.replace(/[^a-zA-Z0-9_-]/g, '_');
    const y2Clean = year2Lbl.replace(/[^a-zA-Z0-9_-]/g, '_');
    XLSX.writeFile(wb, `Category_Annual_Comparison_${y1Clean}_vs_${y2Clean}.xlsx`);
  };

  const chartOption = {
    backgroundColor: 'transparent',
    tooltip: {
      trigger: 'axis',
      axisPointer: { type: 'shadow' },
      backgroundColor: 'rgba(13, 27, 42, 0.9)',
      borderColor: 'rgba(245, 197, 24, 0.3)',
      textStyle: { color: '#fff' }
    },
    legend: {
      textStyle: { color: '#9ca3af' }
    },
    grid: { left: '3%', right: '4%', bottom: '3%', top: '15%', containLabel: true },
    xAxis: {
      type: 'category',
      data: comparisonData?.year1?.monthly?.map(m => m.month) || [],
      axisLine: { lineStyle: { color: 'rgba(255,255,255,0.1)' } },
      axisLabel: { color: '#9ca3af', rotate: 30 }
    },
    yAxis: {
      type: 'value',
      axisLine: { lineStyle: { color: 'rgba(255,255,255,0.1)' } },
      splitLine: { lineStyle: { color: 'rgba(255,255,255,0.05)' } },
      axisLabel: { color: '#9ca3af' }
    },
    series: [
      {
        name: comparisonData?.year1?.label || 'Year 1',
        type: 'bar',
        barGap: '10%',
        itemStyle: {
          color: '#1e3a8a',
          borderRadius: [4, 4, 0, 0]
        },
        data: comparisonData?.year1?.monthly?.map(m => m.total) || []
      },
      {
        name: comparisonData?.year2?.label || 'Year 2',
        type: 'bar',
        itemStyle: {
          color: '#f5c518',
          borderRadius: [4, 4, 0, 0]
        },
        data: comparisonData?.year2?.monthly?.map(m => m.total) || []
      }
    ]
  };

  const categoryPieOption = {
    backgroundColor: 'transparent',
    tooltip: {
      trigger: 'item',
      backgroundColor: 'rgba(13, 27, 42, 0.9)',
      borderColor: 'rgba(245, 197, 24, 0.3)',
      borderWidth: 1,
      textStyle: { color: '#fff', fontSize: 11 },
      formatter: '{b}: ₹{c} ({d}%)'
    },
    legend: {
      bottom: '2%',
      left: 'center',
      textStyle: { color: '#9ca3af', fontSize: 10 }
    },
    series: [
      {
        name: 'Contribution Share',
        type: 'pie',
        radius: ['45%', '70%'],
        avoidLabelOverlap: false,
        padAngle: 3,
        itemStyle: { borderRadius: 10, borderColor: '#0a0f1d', borderWidth: 2 },
        label: { show: false, position: 'center' },
        emphasis: {
          label: { show: true, fontSize: 14, fontWeight: 'bold', formatter: '{b}\n{d}%', color: '#fff' }
        },
        labelLine: { show: false },
        data: comparisonData?.categoryComparison?.categories?.map(c => ({
          value: c.year2Val,
          name: c.name,
          itemStyle: { color: c.color }
        })) || []
      }
    ]
  };

  const categoryBarOption = {
    backgroundColor: 'transparent',
    tooltip: {
      trigger: 'axis',
      axisPointer: { type: 'shadow' },
      backgroundColor: 'rgba(13, 27, 42, 0.9)',
      borderColor: 'rgba(245, 197, 24, 0.3)',
      textStyle: { color: '#fff', fontSize: 11 }
    },
    legend: {
      textStyle: { color: '#9ca3af', fontSize: 11 }
    },
    grid: { left: '3%', right: '4%', bottom: '8%', top: '15%', containLabel: true },
    xAxis: {
      type: 'category',
      data: comparisonData?.categoryComparison?.categories?.map(c => c.name) || [],
      axisLine: { lineStyle: { color: 'rgba(255,255,255,0.1)' } },
      axisLabel: { color: '#9ca3af', fontSize: 11 }
    },
    yAxis: {
      type: 'value',
      axisLine: { lineStyle: { color: 'rgba(255,255,255,0.1)' } },
      splitLine: { lineStyle: { color: 'rgba(255,255,255,0.05)' } },
      axisLabel: { color: '#9ca3af', formatter: (val) => val >= 100000 ? `₹${(val / 100000).toFixed(1)}L` : `₹${val.toLocaleString('en-IN')}` }
    },
    series: [
      {
        name: comparisonData?.year1?.label || 'Base Year',
        type: 'bar',
        barGap: '10%',
        itemStyle: {
          color: '#1e3a8a',
          borderRadius: [4, 4, 0, 0]
        },
        data: comparisonData?.categoryComparison?.categories?.map(c => c.year1Val) || []
      },
      {
        name: comparisonData?.year2?.label || 'Comparison Year',
        type: 'bar',
        itemStyle: {
          color: '#f5c518',
          borderRadius: [4, 4, 0, 0]
        },
        data: comparisonData?.categoryComparison?.categories?.map(c => c.year2Val) || []
      }
    ]
  };

  return (
    <div className="p-6 space-y-6">
      {/* Title */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-3 flex-wrap">
            <h1 className="text-3xl font-bold text-white">
              Annual <span className="gold-gradient-text">Comparison</span>
            </h1>
            {(!selectedModule || selectedModule.code === 'all') && (
              <span className="inline-flex items-center gap-1.5 text-xs font-bold px-2.5 py-1 rounded-full border"
                style={{ color: '#d4af37', borderColor: '#d4af3744', background: '#d4af3718' }}>
                <span className="w-1.5 h-1.5 rounded-full" style={{ background: '#d4af37' }} />
                Scope: All Collections
              </span>
            )}
          </div>
          <p className="text-gray-400 text-sm mt-1">
            Perform relative analysis and track progress differences between reporting financial years
          </p>
        </div>

        {comparisonData && (
          <div className="flex items-center gap-3">
            <button
              onClick={exportComparisonExcel}
              className="flex items-center gap-2 px-4 py-2 bg-gradient-to-r from-gold to-gold-accent text-dark-bg font-bold rounded-xl text-xs transition-all cursor-pointer hover:shadow-lg shadow-gold/10"
            >
              <FileSpreadsheet className="w-4 h-4" />
              <span>Export Comparison (Excel){selectedProIds.length > 0 ? ` (${selectedProIds.length})` : ''}</span>
            </button>
          </div>
        )}
      </div>

      {/* Selectors panel */}
      <div className="glass-card rounded-2xl p-6 flex flex-col md:flex-row items-center justify-between gap-4">
        <div className="flex items-center space-x-4 w-full md:w-auto">
          <div className="flex-1 md:w-64">
            <label className="text-xs text-gray-500 font-bold uppercase tracking-wider block mb-1.5">Base Year</label>
            <select
              value={year1}
              onChange={(e) => setYear1(e.target.value)}
              className="w-full bg-[#0d1b2a]/60 border border-white/10 rounded-xl px-4 py-2.5 text-sm text-white focus:outline-none focus:border-gold transition-colors duration-200"
            >
              <option value="">Select Base Year</option>
              {financialYears.filter(fy => fy._id !== 'all').map(fy => (
                <option key={fy._id} value={fy._id}>{fy.label}</option>
              ))}
            </select>
          </div>
          <div className="flex items-center justify-center p-3 bg-white/5 border border-white/10 rounded-xl text-gold shrink-0 mt-5">
            <ArrowRight className="w-5 h-5" />
          </div>
          <div className="flex-1 md:w-64">
            <label className="text-xs text-gray-500 font-bold uppercase tracking-wider block mb-1.5">Comparison Year</label>
            <select
              value={year2}
              onChange={(e) => setYear2(e.target.value)}
              className="w-full bg-[#0d1b2a]/60 border border-white/10 rounded-xl px-4 py-2.5 text-sm text-white focus:outline-none focus:border-gold transition-colors duration-200"
            >
              <option value="">Select Comparison Year</option>
              {financialYears.filter(fy => fy._id !== 'all').map(fy => (
                <option key={fy._id} value={fy._id}>{fy.label}</option>
              ))}
            </select>
          </div>
        </div>
        <div className="text-gray-500 flex items-center space-x-2 shrink-0">
          <GitCompare className="w-6 h-6 text-gold/60" />
          <span className="text-xs font-semibold uppercase tracking-wider text-gray-400">Relative Delta Index</span>
        </div>
      </div>

      {loading ? (
        <div className="flex items-center justify-center min-h-[300px]">
          <div className="animate-spin rounded-full h-12 w-12 border-t-2 border-b-2 border-gold" />
        </div>
      ) : comparisonData ? (
        <div className="space-y-6 animate-fadeIn pb-12">
          {/* Delta KPI Dashboard */}
          {(!selectedModule || selectedModule.code === 'all') ? (
            <div className="grid grid-cols-1 md:grid-cols-4 gap-6">
              <div className="glass-card rounded-2xl p-6">
                <p className="text-xs font-bold text-gray-400 uppercase tracking-widest">Base Year Total</p>
                <h3 className="text-2xl font-bold text-white mt-1">
                  <AnimatedCounter value={comparisonData.year1.total} formatAsCurrency={true} />
                </h3>
                <p className="text-xs text-gray-400 mt-1">{comparisonData.year1.label}</p>
              </div>
              <div className="glass-card rounded-2xl p-6">
                <p className="text-xs font-bold text-gray-400 uppercase tracking-widest">Comp Year Total</p>
                <h3 className="text-2xl font-bold text-white mt-1">
                  <AnimatedCounter value={comparisonData.year2.total} formatAsCurrency={true} />
                </h3>
                <p className="text-xs text-gray-400 mt-1">{comparisonData.year2.label}</p>
              </div>
              <div className="glass-card rounded-2xl p-6 border-l-4" style={{ borderColor: comparisonData.categoryComparison?.highest?.color || '#d4af37' }}>
                <p className="text-xs font-bold text-gray-400 uppercase tracking-widest">🏆 Highest Category</p>
                <h4 className="text-lg font-bold text-white mt-2 truncate">{comparisonData.categoryComparison?.highest?.name || '—'}</h4>
                <p className="text-2xl font-extrabold mt-1" style={{ color: comparisonData.categoryComparison?.highest?.color || '#d4af37' }}>
                  ₹{(comparisonData.categoryComparison?.highest?.year2Val || 0).toLocaleString('en-IN')}
                </p>
                <p className="text-xs text-gray-500 mt-1">{comparisonData.categoryComparison?.highest?.contributionPct || 0}% contribution</p>
              </div>
              <div className="glass-card rounded-2xl p-6 border-l-4 border-l-rose-500/50">
                <p className="text-xs font-bold text-gray-400 uppercase tracking-widest">⚠ Lowest Category</p>
                <h4 className="text-lg font-bold text-white mt-2 truncate">{comparisonData.categoryComparison?.lowest?.name || '—'}</h4>
                <p className="text-2xl font-extrabold text-rose-400 mt-1">
                  ₹{(comparisonData.categoryComparison?.lowest?.year2Val || 0).toLocaleString('en-IN')}
                </p>
                <p className="text-xs text-gray-500 mt-1">{comparisonData.categoryComparison?.lowest?.contributionPct || 0}% contribution</p>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-4 gap-6">
              <div className="glass-card rounded-2xl p-6">
                <p className="text-xs font-bold text-gray-400 uppercase tracking-widest">Base Year Total</p>
                <h3 className="text-2xl font-bold text-white mt-1">
                  <AnimatedCounter value={comparisonData.year1.total} formatAsCurrency={true} />
                </h3>
                <p className="text-xs text-gray-400 mt-1">{comparisonData.year1.label}</p>
              </div>
              <div className="glass-card rounded-2xl p-6">
                <p className="text-xs font-bold text-gray-400 uppercase tracking-widest">Comp Year Total</p>
                <h3 className="text-2xl font-bold text-white mt-1">
                  <AnimatedCounter value={comparisonData.year2.total} formatAsCurrency={true} />
                </h3>
                <p className="text-xs text-gray-400 mt-1">{comparisonData.year2.label}</p>
              </div>
              <div className="glass-card rounded-2xl p-6">
                <p className="text-xs font-bold text-gray-400 uppercase tracking-widest">Amount Delta</p>
                <h3 className={`text-2xl font-bold mt-1 ${comparisonData.diff >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                  <AnimatedCounter value={comparisonData.diff} formatAsCurrency={true} prefix={comparisonData.diff >= 0 ? '+' : ''} />
                </h3>
                <p className="text-xs text-gray-400 mt-1">Difference Index</p>
              </div>
              <div className="glass-card rounded-2xl p-6">
                <p className="text-xs font-bold text-gray-400 uppercase tracking-widest">Growth Index</p>
                <h3 className={`text-2xl font-bold mt-1 ${comparisonData.growthPct >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                  <AnimatedCounter value={comparisonData.growthPct} formatAsCurrency={false} suffix="%" prefix={comparisonData.growthPct >= 0 ? '+' : ''} />
                </h3>
                <p className="text-xs text-gray-400 mt-1">Percentage Change</p>
              </div>
            </div>
          )}

          {/* Render charts/tables conditionally */}
          {(!selectedModule || selectedModule.code === 'all') ? (
            <>
              {/* Full-Width Collection Categories Monthly & Annual Comparison Table */}
              <div className="glass-card rounded-2xl p-6 space-y-6 border border-white/10 shadow-2xl">
                {/* Header */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-white/10 pb-5">
                  <div>
                    <h3 className="text-xl font-extrabold text-white flex items-center gap-2 flex-wrap">
                      <div className="p-2 rounded-xl bg-gold/10 border border-gold/20 text-gold">
                        <Layers className="w-5 h-5" />
                      </div>
                      <span>Collection Categories Comparison</span>
                      <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-gold/10 text-gold border border-gold/30">
                        {comparisonData.year1.label} vs {comparisonData.year2.label}
                      </span>
                    </h3>
                    <p className="text-xs text-gray-400 mt-1">
                      Month-by-month and annual performance breakdown across collection categories
                    </p>
                  </div>

                  <div className="flex items-center gap-2.5 flex-wrap">
                    {/* View Mode Toggle */}
                    <div className="flex items-center bg-slate-900/90 border border-white/10 rounded-xl p-1 text-xs">
                      <button
                        type="button"
                        onClick={() => setCategoryViewMode('compYear')}
                        className={`px-3 py-1.5 rounded-lg font-bold transition-all cursor-pointer ${
                          categoryViewMode === 'compYear'
                            ? 'bg-gold text-dark-bg shadow-md'
                            : 'text-gray-400 hover:text-white'
                        }`}
                      >
                        {comparisonData.year2.label}
                      </button>
                      <button
                        type="button"
                        onClick={() => setCategoryViewMode('baseYear')}
                        className={`px-3 py-1.5 rounded-lg font-bold transition-all cursor-pointer ${
                          categoryViewMode === 'baseYear'
                            ? 'bg-gold text-dark-bg shadow-md'
                            : 'text-gray-400 hover:text-white'
                        }`}
                      >
                        {comparisonData.year1.label}
                      </button>
                      <button
                        type="button"
                        onClick={() => setCategoryViewMode('monthlyGrowth')}
                        className={`px-3 py-1.5 rounded-lg font-bold transition-all cursor-pointer ${
                          categoryViewMode === 'monthlyGrowth'
                            ? 'bg-gold text-dark-bg shadow-md'
                            : 'text-gray-400 hover:text-white'
                        }`}
                      >
                        Growth %
                      </button>
                      <button
                        type="button"
                        onClick={() => setCategoryViewMode('summary')}
                        className={`px-3 py-1.5 rounded-lg font-bold transition-all cursor-pointer ${
                          categoryViewMode === 'summary'
                            ? 'bg-gold text-dark-bg shadow-md'
                            : 'text-gray-400 hover:text-white'
                        }`}
                      >
                        Summary Only
                      </button>
                    </div>

                    <button
                      onClick={exportCategoryExcel}
                      className="flex items-center gap-1.5 px-3.5 py-2 bg-gradient-to-r from-gold to-gold-accent text-dark-bg font-extrabold rounded-xl text-xs transition-all cursor-pointer hover:shadow-lg shadow-gold/20"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Export Categories</span>
                    </button>
                  </div>
                </div>

                {/* Table */}
                <div className="overflow-x-auto rounded-xl border border-white/10 bg-[#070b16]">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead>
                      <tr className="bg-[#0f172a] text-gray-300 uppercase text-[11px] font-bold border-b border-white/10">
                        <th className="py-3 px-4 min-w-[200px] sticky left-0 z-20 bg-[#0f172a] border-r border-white/10 shadow-[2px_0_5px_rgba(0,0,0,0.3)]">
                          Category
                        </th>

                        {/* Month Columns */}
                        {categoryViewMode !== 'summary' && months.map(m => (
                          <th key={m} className="py-3 px-3 text-right min-w-[90px] border-r border-white/5">
                            {m.substring(0, 3)}
                          </th>
                        ))}

                        <th className="py-3 px-3 text-right min-w-[120px] text-gray-300 font-bold border-r border-white/10">
                          {comparisonData.year1.label}
                        </th>
                        <th className="py-3 px-4 text-right min-w-[130px] text-gold font-extrabold border-r border-white/10 bg-gold/5">
                          {comparisonData.year2.label}
                        </th>
                        <th className="py-3 px-3 text-right min-w-[110px] text-gray-300 font-bold border-r border-white/10">
                          Difference
                        </th>
                        <th className="py-3 px-3 text-right min-w-[95px] text-gray-300 font-bold border-r border-white/10">
                          Growth %
                        </th>
                        <th className="py-3 px-4 text-right min-w-[120px] text-gray-300 font-bold border-r border-white/10">
                          Share
                        </th>
                        <th className="py-3 px-4 text-right min-w-[110px] text-emerald-400 font-extrabold bg-emerald-500/5">
                          {comparisonData.year2.label} Avg
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/5">
                      {comparisonData.categoryComparison?.categories?.map((cat) => (
                        <tr key={cat.code} className="hover:bg-white/[0.03] transition-colors group">
                          <td className="py-3 px-4 sticky left-0 z-10 bg-[#070b16] group-hover:bg-[#0c1326] border-r border-white/10 shadow-[2px_0_5px_rgba(0,0,0,0.3)]">
                            <div className="flex items-center gap-2.5">
                              <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: cat.color }} />
                              <div>
                                <div className="font-bold text-white group-hover:text-gold transition-colors">{cat.name}</div>
                                <div className="text-[10px] text-gray-500 uppercase font-semibold">{cat.code}</div>
                              </div>
                            </div>
                          </td>

                          {/* Month Data Cells */}
                          {categoryViewMode !== 'summary' && months.map(m => {
                            let displayVal = '—';
                            let isPositive = true;

                            if (categoryViewMode === 'baseYear') {
                              const v = cat.monthlyAmounts1?.[m] || 0;
                              displayVal = v > 0 ? `₹${v.toLocaleString('en-IN')}` : '—';
                            } else if (categoryViewMode === 'monthlyGrowth') {
                              const g = cat.monthlyGrowth?.[m];
                              isPositive = g >= 0;
                              displayVal = g !== undefined && g !== null ? `${g >= 0 ? '+' : ''}${g}%` : '—';
                            } else {
                              // compYear default
                              const v = cat.monthlyAmounts2?.[m] || 0;
                              displayVal = v > 0 ? `₹${v.toLocaleString('en-IN')}` : '—';
                            }

                            return (
                              <td
                                key={m}
                                className={`py-3 px-3 text-right border-r border-white/5 ${
                                  categoryViewMode === 'monthlyGrowth'
                                    ? (displayVal === '—' ? 'text-gray-600' : isPositive ? 'text-emerald-400 font-bold' : 'text-rose-400 font-bold')
                                    : (displayVal === '—' ? 'text-gray-600 font-normal' : 'text-gray-200 font-semibold')
                                }`}
                              >
                                {displayVal}
                              </td>
                            );
                          })}

                          {/* Summary Columns */}
                          <td className="py-3 px-3 text-right font-semibold text-gray-300 border-r border-white/10">
                            ₹{(cat.year1Val || 0).toLocaleString('en-IN')}
                          </td>
                          <td className="py-3 px-4 text-right font-extrabold text-gold bg-gold/[0.02] border-r border-white/10">
                            ₹{(cat.year2Val || 0).toLocaleString('en-IN')}
                          </td>
                          <td className={`py-3 px-3 text-right font-bold border-r border-white/10 ${
                            (cat.diff || 0) >= 0 ? 'text-emerald-400' : 'text-rose-400'
                          }`}>
                            {(cat.diff || 0) >= 0 ? '+' : ''}₹{(cat.diff || 0).toLocaleString('en-IN')}
                          </td>
                          <td className="py-3 px-3 text-right border-r border-white/10">
                            <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-extrabold ${
                              (cat.growthPct || 0) >= 0 ? 'bg-emerald-500/10 text-emerald-400' : 'bg-rose-500/10 text-rose-400'
                            }`}>
                              {(cat.growthPct || 0) >= 0 ? '+' : ''}{cat.growthPct || 0}%
                            </span>
                          </td>
                          <td className="py-3 px-4 text-right font-semibold border-r border-white/10">
                            <div className="flex items-center justify-end gap-2">
                              <span>{cat.contributionPct || 0}%</span>
                              <div className="w-12 bg-white/5 rounded-full h-1.5 hidden sm:block">
                                <div className="h-1.5 rounded-full" style={{ width: `${Math.min(100, cat.contributionPct || 0)}%`, backgroundColor: cat.color }} />
                              </div>
                            </div>
                          </td>
                          <td className="py-3 px-4 text-right font-bold text-emerald-400 bg-emerald-500/[0.02]">
                            ₹{(cat.avg2 || 0).toLocaleString('en-IN')}<span className="text-[9px] text-gray-500 block font-normal">/mo</span>
                          </td>
                        </tr>
                      ))}
                    </tbody>

                    {/* Grand Totals Footer */}
                    <tfoot>
                      <tr className="bg-[#0c1529] font-extrabold text-white border-t-2 border-white/20">
                        <td className="py-3 px-4 sticky left-0 z-20 bg-[#0c1529] border-r border-white/10 uppercase tracking-wider text-xs">
                          TOTAL ALL CATEGORIES
                        </td>

                        {/* Month Total Cells */}
                        {categoryViewMode !== 'summary' && months.map(m => {
                          const cats = comparisonData.categoryComparison?.categories || [];
                          if (categoryViewMode === 'baseYear') {
                            const mTotal = cats.reduce((sum, c) => sum + (c.monthlyAmounts1?.[m] || 0), 0);
                            return (
                              <td key={m} className="py-3 px-3 text-right border-r border-white/5 text-gray-200 font-bold">
                                {mTotal > 0 ? `₹${mTotal.toLocaleString('en-IN')}` : '—'}
                              </td>
                            );
                          } else if (categoryViewMode === 'monthlyGrowth') {
                            const m1 = cats.reduce((sum, c) => sum + (c.monthlyAmounts1?.[m] || 0), 0);
                            const m2 = cats.reduce((sum, c) => sum + (c.monthlyAmounts2?.[m] || 0), 0);
                            const g = m1 > 0 ? Math.round(((m2 - m1) / m1 * 100) * 10) / 10 : (m2 > 0 ? 100 : 0);
                            return (
                              <td key={m} className={`py-3 px-3 text-right border-r border-white/5 font-extrabold ${
                                g >= 0 ? 'text-emerald-400' : 'text-rose-400'
                              }`}>
                                {g >= 0 ? '+' : ''}{g}%
                              </td>
                            );
                          } else {
                            // compYear default
                            const mTotal = cats.reduce((sum, c) => sum + (c.monthlyAmounts2?.[m] || 0), 0);
                            return (
                              <td key={m} className="py-3 px-3 text-right border-r border-white/5 text-gray-200 font-bold">
                                {mTotal > 0 ? `₹${mTotal.toLocaleString('en-IN')}` : '—'}
                              </td>
                            );
                          }
                        })}

                        {/* Footer Totals */}
                        {(() => {
                          const cats = comparisonData.categoryComparison?.categories || [];
                          const sum1 = cats.reduce((sum, c) => sum + (c.year1Val || 0), 0);
                          const sum2 = cats.reduce((sum, c) => sum + (c.year2Val || 0), 0);
                          const diff = sum2 - sum1;
                          const growth = sum1 > 0 ? Math.round((diff / sum1 * 100) * 100) / 100 : 0;
                          return (
                            <>
                              <td className="py-3 px-3 text-right text-gray-200 font-bold border-r border-white/10">
                                ₹{sum1.toLocaleString('en-IN')}
                              </td>
                              <td className="py-3 px-4 text-right text-gold text-sm font-extrabold bg-gold/10 border-r border-white/10">
                                ₹{sum2.toLocaleString('en-IN')}
                              </td>
                              <td className={`py-3 px-3 text-right font-extrabold border-r border-white/10 ${
                                diff >= 0 ? 'text-emerald-400' : 'text-rose-400'
                              }`}>
                                {diff >= 0 ? '+' : ''}₹{diff.toLocaleString('en-IN')}
                              </td>
                              <td className="py-3 px-3 text-right border-r border-white/10">
                                <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-extrabold ${
                                  growth >= 0 ? 'bg-emerald-500/20 text-emerald-400' : 'bg-rose-500/20 text-rose-400'
                                }`}>
                                  {growth >= 0 ? '+' : ''}{growth}%
                                </span>
                              </td>
                              <td className="py-3 px-4 text-right font-bold text-gray-300 border-r border-white/10">
                                100%
                              </td>
                              <td className="py-3 px-4 text-right text-emerald-400 text-sm font-extrabold bg-emerald-500/10">
                                ₹{Math.round(sum2 / 12).toLocaleString('en-IN')}
                                <span className="text-[9px] text-gray-400 block font-normal">/mo avg</span>
                              </td>
                            </>
                          );
                        })()}
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </div>

              {/* Side-by-side Charts: Pie Chart and Bar Chart */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                {/* Pie Chart */}
                <div className="glass-card rounded-2xl p-6">
                  <h3 className="text-lg font-bold text-white flex items-center mb-5">
                    <PieChart className="w-5 h-5 mr-2 text-gold" />
                    Contribution Share ({comparisonData.year2.label})
                  </h3>
                  <div className="h-80">
                    <EChartWrapper option={categoryPieOption} />
                  </div>
                </div>

                {/* Category Bar Chart */}
                <div className="glass-card rounded-2xl p-6">
                  <h3 className="text-lg font-bold text-white flex items-center mb-4">
                    <BarChart2 className="w-5 h-5 mr-2 text-gold" />
                    Category Annual Growth Comparison
                  </h3>
                  <div className="h-80">
                    <EChartWrapper option={categoryBarOption} />
                  </div>
                </div>
              </div>
            </>
          ) : (
            <>
              {/* Grouped Bar Chart */}
              <div className="glass-card rounded-2xl p-6">
                <h3 className="text-lg font-bold text-white mb-4 flex items-center">
                  <BarChart2 className="w-5 h-5 mr-2 text-gold" />
                  Monthly Comparison Distribution
                </h3>
                <div className="h-96">
                  <EChartWrapper option={chartOption} />
                </div>
              </div>

              {/* Performers Difference Analysis */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                {/* Top Growth Contributors */}
                <div className="glass-card rounded-2xl p-6">
                  <h3 className="text-lg font-bold text-emerald-400 flex items-center mb-4">
                    <TrendingUp className="w-5 h-5 mr-2" />
                    Top Growth Contributors
                  </h3>
                  <div className="space-y-4">
                    {performers.growth.length > 0 ? (
                      performers.growth.map(p => (
                        <div key={p.proId} className="p-4 bg-emerald-500/5 border border-emerald-500/10 rounded-xl flex items-center justify-between">
                          <div>
                            <h4 className="font-semibold text-white text-sm">{p.name}</h4>
                            <p className="text-xs text-gray-400 mt-1">
                              Base: ₹{p.prev.toLocaleString('en-IN')} → Comp: ₹{p.curr.toLocaleString('en-IN')}
                            </p>
                          </div>
                          <div className="text-right">
                            <span className="text-sm font-bold text-emerald-400 block">+₹{p.diff.toLocaleString('en-IN')}</span>
                            <span className="text-xs text-emerald-500 bg-emerald-500/10 px-2 py-0.5 rounded-full font-semibold">+{p.pct}%</span>
                          </div>
                        </div>
                      ))
                    ) : (
                      <p className="text-sm text-gray-400 text-center py-4">No growing contributors found</p>
                    )}
                  </div>
                </div>

                {/* Top Declining Contributors */}
                <div className="glass-card rounded-2xl p-6">
                  <h3 className="text-lg font-bold text-rose-400 flex items-center mb-4">
                    <TrendingDown className="w-5 h-5 mr-2" />
                    Top Declining Contributors
                  </h3>
                  <div className="space-y-4">
                    {performers.decline.length > 0 ? (
                      performers.decline.map(p => (
                        <div key={p.proId} className="p-4 bg-rose-500/5 border border-rose-500/10 rounded-xl flex items-center justify-between">
                          <div>
                            <h4 className="font-semibold text-white text-sm">{p.name}</h4>
                            <p className="text-xs text-gray-400 mt-1">
                              Base: ₹{p.prev.toLocaleString('en-IN')} → Comp: ₹{p.curr.toLocaleString('en-IN')}
                            </p>
                          </div>
                          <div className="text-right">
                            <span className="text-sm font-bold text-rose-400 block">₹{p.diff.toLocaleString('en-IN')}</span>
                            <span className="text-xs text-rose-500 bg-rose-500/10 px-2 py-0.5 rounded-full font-semibold">{p.pct}%</span>
                          </div>
                        </div>
                      ))
                    ) : (
                      <p className="text-sm text-gray-400 text-center py-4">No declining contributors found</p>
                    )}
                  </div>
                </div>
              </div>
            </>
          )}

          {/* ── PRO-Wise Annual Collection Comparison Report ── */}
          <div className="glass-card rounded-2xl p-6 space-y-6 border border-white/10 shadow-2xl">
            {/* Section Header */}
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-white/10 pb-5">
              <div>
                <div className="flex items-center gap-3">
                  <div className="p-2.5 rounded-xl bg-gold/10 border border-gold/20 text-gold">
                    <Users className="w-5 h-5" />
                  </div>
                  <div>
                    <h2 className="text-xl font-extrabold text-white tracking-wide flex items-center gap-2 flex-wrap">
                      <span>PRO-Wise Collection Comparison Report</span>
                      <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-gold/10 text-gold border border-gold/30">
                        {comparisonData.year1.label} vs {comparisonData.year2.label}
                      </span>
                    </h2>
                    <p className="text-xs text-gray-400 mt-0.5">
                      Individual PRO month-by-month comparative analysis, performance delta & growth indices
                    </p>
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2.5 flex-wrap">
                {/* View Mode Toggle */}
                <div className="flex items-center bg-slate-900/90 border border-white/10 rounded-xl p-1 text-xs">
                  <button
                    type="button"
                    onClick={() => setTableViewMode('compYear')}
                    className={`px-3 py-1.5 rounded-lg font-bold transition-all cursor-pointer ${
                      tableViewMode === 'compYear'
                        ? 'bg-gold text-dark-bg shadow-md'
                        : 'text-gray-400 hover:text-white'
                    }`}
                  >
                    {comparisonData.year2.label}
                  </button>
                  <button
                    type="button"
                    onClick={() => setTableViewMode('baseYear')}
                    className={`px-3 py-1.5 rounded-lg font-bold transition-all cursor-pointer ${
                      tableViewMode === 'baseYear'
                        ? 'bg-gold text-dark-bg shadow-md'
                        : 'text-gray-400 hover:text-white'
                    }`}
                  >
                    {comparisonData.year1.label}
                  </button>
                  <button
                    type="button"
                    onClick={() => setTableViewMode('monthlyGrowth')}
                    className={`px-3 py-1.5 rounded-lg font-bold transition-all cursor-pointer ${
                      tableViewMode === 'monthlyGrowth'
                        ? 'bg-gold text-dark-bg shadow-md'
                        : 'text-gray-400 hover:text-white'
                    }`}
                  >
                    Growth %
                  </button>
                  <button
                    type="button"
                    onClick={() => setTableViewMode('summary')}
                    className={`px-3 py-1.5 rounded-lg font-bold transition-all cursor-pointer ${
                      tableViewMode === 'summary'
                        ? 'bg-gold text-dark-bg shadow-md'
                        : 'text-gray-400 hover:text-white'
                    }`}
                  >
                    Summary Only
                  </button>
                </div>

                {/* Export Excel Button */}
                <button
                  onClick={exportComparisonExcel}
                  className="flex items-center gap-1.5 px-3.5 py-2 bg-gradient-to-r from-gold to-gold-accent text-dark-bg font-extrabold rounded-xl text-xs transition-all cursor-pointer hover:shadow-lg shadow-gold/20"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Export Excel{selectedProIds.length > 0 ? ` (${selectedProIds.length})` : ''}</span>
                </button>
              </div>
            </div>

            {/* Quick Comparison Summary Cards */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
              <div className="bg-white/[0.02] border border-white/10 rounded-xl p-4">
                <span className="text-[10px] font-bold text-gray-400 uppercase tracking-widest block">
                  {comparisonData.year2.label} Total
                </span>
                <span className="text-lg sm:text-xl font-extrabold text-gold mt-1 block">
                  ₹{filteredProRows.reduce((sum, r) => sum + (r.total2 || 0), 0).toLocaleString('en-IN')}
                </span>
              </div>
              <div className="bg-white/[0.02] border border-white/10 rounded-xl p-4">
                <span className="text-[10px] font-bold text-gray-400 uppercase tracking-widest block">
                  {comparisonData.year1.label} Total
                </span>
                <span className="text-lg sm:text-xl font-extrabold text-white mt-1 block">
                  ₹{filteredProRows.reduce((sum, r) => sum + (r.total1 || 0), 0).toLocaleString('en-IN')}
                </span>
              </div>
              <div className="bg-white/[0.02] border border-white/10 rounded-xl p-4">
                <span className="text-[10px] font-bold text-gray-400 uppercase tracking-widest block">
                  Overall Delta & Growth
                </span>
                {(() => {
                  const t1 = filteredProRows.reduce((sum, r) => sum + (r.total1 || 0), 0);
                  const t2 = filteredProRows.reduce((sum, r) => sum + (r.total2 || 0), 0);
                  const d = t2 - t1;
                  const g = t1 > 0 ? ((d / t1) * 100).toFixed(1) : (t2 > 0 ? 100 : 0);
                  return (
                    <span className={`text-lg sm:text-xl font-extrabold mt-1 block ${d >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                      {d >= 0 ? '+' : ''}₹{d.toLocaleString('en-IN')} ({d >= 0 ? '+' : ''}{g}%)
                    </span>
                  );
                })()}
              </div>
              <div className="bg-white/[0.02] border border-white/10 rounded-xl p-4">
                <span className="text-[10px] font-bold text-gray-400 uppercase tracking-widest block">
                  Active Contributing PROs
                </span>
                <span className="text-lg sm:text-xl font-extrabold text-white mt-1 block">
                  {filteredProRows.filter(r => r.total2 > 0).length} <span className="text-xs font-normal text-gray-400">/ {filteredProRows.length} PROs</span>
                </span>
              </div>
            </div>

            {/* Filter and Search Bar */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white/[0.01] p-3 rounded-xl border border-white/5">
              <div className="flex items-center gap-3 flex-1 max-w-md">
                <div className="relative w-full">
                  <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    placeholder="Search PRO name, area, designation..."
                    value={proSearch}
                    onChange={(e) => { setProSearch(e.target.value); setProPage(1); }}
                    className="w-full pl-9 pr-3 py-1.5 text-xs bg-slate-900/80 border border-white/10 rounded-lg text-white placeholder-gray-500 focus:outline-none focus:border-gold/50"
                  />
                  {proSearch && (
                    <button
                      onClick={() => setProSearch('')}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-white"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-3 flex-wrap">
                {/* PRO Name Multi-Select Filter */}
                <div className="flex items-center gap-1.5 text-xs relative" ref={proDropdownRef}>
                  <span className="text-gray-400 font-medium whitespace-nowrap">PRO Name:</span>
                  <div className="relative">
                    <button
                      type="button"
                      onClick={() => setProDropdownOpen(!proDropdownOpen)}
                      className={`flex items-center justify-between gap-2 bg-slate-900 border rounded-lg px-2.5 py-1 text-xs text-white focus:outline-none cursor-pointer transition-colors ${
                        selectedProIds.length > 0
                          ? 'border-gold text-gold shadow-sm shadow-gold/20'
                          : 'border-white/10 hover:border-gold/50'
                      }`}
                      style={{ minWidth: '160px', maxWidth: '240px' }}
                    >
                      <span className="truncate text-left font-semibold">
                        {selectedProIds.length === 0
                          ? 'All PROs'
                          : selectedProIds.length === 1
                            ? (allPros.find(p => p.proId === selectedProIds[0])?.name || '1 PRO Selected')
                            : `${selectedProIds.length} PROs Selected`}
                      </span>
                      <div className="flex items-center gap-1 shrink-0">
                        {selectedProIds.length > 0 && (
                          <span className="bg-gold text-dark-bg font-extrabold text-[10px] px-1.5 py-0.2 rounded-full">
                            {selectedProIds.length}
                          </span>
                        )}
                        <ChevronDown className="w-3.5 h-3.5 text-gold shrink-0" />
                      </div>
                    </button>

                    {selectedProIds.length > 0 && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleClearProSelection();
                        }}
                        title="Reset to All PROs"
                        className="absolute -top-1.5 -right-1.5 w-4 h-4 rounded-full bg-rose-500 text-white flex items-center justify-center hover:bg-rose-600 text-[10px] shadow cursor-pointer z-10"
                      >
                        <X className="w-2.5 h-2.5 stroke-[3]" />
                      </button>
                    )}
                  </div>

                  {/* Popover Dropdown */}
                  {proDropdownOpen && (
                    <div className="absolute top-full left-0 mt-1.5 z-50 w-72 bg-[#0c1427] border border-gold/30 rounded-xl shadow-2xl p-2.5 backdrop-blur-md">
                      <div className="relative mb-2">
                        <Search className="w-3.5 h-3.5 text-gray-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          placeholder="Search PRO by name or area..."
                          value={proFilterSearch}
                          onChange={(e) => setProFilterSearch(e.target.value)}
                          className="w-full pl-8 pr-2.5 py-1 text-xs bg-slate-900 border border-white/10 rounded-lg text-white placeholder-gray-500 focus:outline-none focus:border-gold/50"
                          autoFocus
                        />
                        {proFilterSearch && (
                          <button
                            onClick={() => setProFilterSearch('')}
                            className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-white"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        )}
                      </div>

                      <div className="flex items-center justify-between px-1 py-1 border-b border-white/5 mb-1.5 text-[11px]">
                        <button
                          type="button"
                          onClick={handleSelectAllPros}
                          className="text-gold hover:underline font-bold cursor-pointer"
                        >
                          {selectedProIds.length === allPros.length ? 'Deselect All' : 'Select All'}
                        </button>
                        <button
                          type="button"
                          onClick={handleClearProSelection}
                          className={`cursor-pointer ${
                            selectedProIds.length === 0 ? 'text-gold font-bold' : 'text-gray-400 hover:text-white'
                          }`}
                        >
                          All PROs (Default)
                        </button>
                      </div>

                      <div className="max-h-60 overflow-y-auto space-y-0.5 custom-scrollbar pr-0.5">
                        {dropdownFilteredPros.length === 0 ? (
                          <div className="text-gray-500 text-xs p-3 text-center">No PRO officers found</div>
                        ) : (
                          dropdownFilteredPros.map(p => {
                            const isSelected = selectedProIds.includes(p.proId);
                            return (
                              <button
                                key={p.proId}
                                type="button"
                                onClick={() => toggleProSelection(p.proId)}
                                className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs text-left transition-colors cursor-pointer ${
                                  isSelected ? 'bg-gold/15 text-white' : 'text-gray-300 hover:bg-white/5'
                                }`}
                              >
                                <div className="flex items-center gap-2 min-w-0">
                                  <span className={`w-3.5 h-3.5 rounded border flex items-center justify-center shrink-0 transition-all ${
                                    isSelected ? 'bg-gold border-gold text-dark-bg' : 'border-white/20'
                                  }`}>
                                    {isSelected && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                                  </span>
                                  <span className={`truncate font-medium ${isSelected ? 'text-gold font-bold' : ''}`}>
                                    {p.name}
                                  </span>
                                </div>
                                {p.area && (
                                  <span className="text-[10px] text-gray-500 shrink-0 ml-2 truncate max-w-[80px]">
                                    {p.area}
                                  </span>
                                )}
                              </button>
                            );
                          })
                        )}
                      </div>

                      <div className="mt-2 pt-2 border-t border-white/5 flex items-center justify-between text-[11px] text-gray-400 px-1">
                        <span>
                          {selectedProIds.length === 0
                            ? `All (${allPros.length}) will export`
                            : `${selectedProIds.length} of ${allPros.length} selected`}
                        </span>
                        <button
                          type="button"
                          onClick={() => setProDropdownOpen(false)}
                          className="px-2.5 py-0.5 bg-gold/20 hover:bg-gold/30 text-gold font-bold rounded-md transition-colors cursor-pointer"
                        >
                          Done
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                {/* Sort */}
                <div className="flex items-center gap-1.5 text-xs">
                  <span className="text-gray-400">Sort:</span>
                  <select
                    value={proSortField}
                    onChange={(e) => {
                      const f = e.target.value;
                      if (proSortField === f) setProSortAsc(!proSortAsc);
                      else { setProSortField(f); setProSortAsc(false); }
                    }}
                    className="bg-slate-900 border border-white/10 rounded-lg px-2.5 py-1 text-xs text-white focus:outline-none focus:border-gold/50 cursor-pointer"
                  >
                    <option value="total2">{comparisonData.year2.label} Total</option>
                    <option value="total1">{comparisonData.year1.label} Total</option>
                    <option value="diff">Amount Delta (Diff)</option>
                    <option value="growth">Growth %</option>
                    <option value="name">PRO Name</option>
                    <option value="rank">Rank</option>
                  </select>
                  <button
                    onClick={() => setProSortAsc(!proSortAsc)}
                    className="p-1.5 bg-slate-900 border border-white/10 rounded-lg text-gray-300 hover:text-white cursor-pointer"
                    title={proSortAsc ? 'Ascending' : 'Descending'}
                  >
                    <ArrowUpDown className="w-3.5 h-3.5 text-gold" />
                  </button>
                </div>

                {/* Show */}
                <div className="flex items-center gap-1.5 text-xs">
                  <span className="text-gray-400">Show:</span>
                  <select
                    value={proPageSize}
                    onChange={(e) => { setProPageSize(Number(e.target.value)); setProPage(1); }}
                    className="bg-slate-900 border border-white/10 rounded-lg px-2 py-1 text-xs text-white focus:outline-none focus:border-gold/50 cursor-pointer"
                  >
                    <option value={10}>10</option>
                    <option value={15}>15</option>
                    <option value={25}>25</option>
                    <option value={50}>50</option>
                    <option value={100}>All</option>
                  </select>
                </div>
              </div>
            </div>

            {/* Table Container */}
            <div className="relative overflow-x-auto rounded-xl border border-white/10 bg-[#070b16]">
              {filteredProRows.length === 0 ? (
                <div className="text-center p-12 text-gray-400 text-sm">
                  No PRO comparison records found matching your filters.
                </div>
              ) : (
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="bg-[#0f172a] text-gray-300 uppercase text-[11px] font-bold border-b border-white/10">
                      <th className="py-3 px-3 text-center w-12 sticky left-0 z-20 bg-[#0f172a] border-r border-white/10 shadow-[2px_0_5px_rgba(0,0,0,0.3)]">
                        #
                      </th>
                      <th className="py-3 px-4 min-w-[200px] sticky left-12 z-20 bg-[#0f172a] border-r border-white/10 shadow-[2px_0_5px_rgba(0,0,0,0.3)]">
                        PRO Officer
                      </th>

                      {/* Month Columns (hidden in 'summary' mode) */}
                      {tableViewMode !== 'summary' && months.map(m => (
                        <th key={m} className="py-3 px-3 text-right min-w-[90px] border-r border-white/5">
                          {m.substring(0, 3)}
                        </th>
                      ))}

                      <th className="py-3 px-3 text-right min-w-[120px] text-gray-300 font-bold border-r border-white/10">
                        {comparisonData.year1.label}
                      </th>
                      <th className="py-3 px-4 text-right min-w-[130px] text-gold font-extrabold border-r border-white/10 bg-gold/5">
                        {comparisonData.year2.label}
                      </th>
                      <th className="py-3 px-3 text-right min-w-[110px] text-gray-300 font-bold border-r border-white/10">
                        Difference
                      </th>
                      <th className="py-3 px-3 text-right min-w-[95px] text-gray-300 font-bold border-r border-white/10">
                        Growth %
                      </th>
                      <th className="py-3 px-4 text-right min-w-[120px] text-emerald-400 font-extrabold bg-emerald-500/5">
                        {comparisonData.year2.label} Avg
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/5">
                    {paginatedProRows.map((row) => (
                      <tr key={row.proId} className="hover:bg-white/[0.03] transition-colors group">
                        <td className="py-2.5 px-3 text-center text-gray-400 font-semibold sticky left-0 z-10 bg-[#070b16] group-hover:bg-[#0c1326] border-r border-white/10 shadow-[2px_0_5px_rgba(0,0,0,0.3)]">
                          {row.rank}
                        </td>
                        <td className="py-2.5 px-4 sticky left-12 z-10 bg-[#070b16] group-hover:bg-[#0c1326] border-r border-white/10 shadow-[2px_0_5px_rgba(0,0,0,0.3)]">
                          <div className="font-bold text-white group-hover:text-gold transition-colors truncate max-w-[180px]">
                            {row.name}
                          </div>
                          <div className="text-[10px] text-gray-400 truncate max-w-[180px]">
                            {row.area} {row.status === 'inactive' && <span className="text-rose-400 font-semibold ml-1">(Inactive)</span>}
                          </div>
                        </td>

                        {/* Month Data Cells */}
                        {tableViewMode !== 'summary' && months.map(m => {
                          let displayVal = '—';
                          let isPositive = true;

                          if (tableViewMode === 'baseYear') {
                            const v = row.monthlyAmounts1?.[m] || 0;
                            displayVal = v > 0 ? `₹${v.toLocaleString('en-IN')}` : '—';
                          } else if (tableViewMode === 'monthlyGrowth') {
                            const g = row.monthlyGrowth?.[m];
                            isPositive = g >= 0;
                            displayVal = g !== undefined && g !== null ? `${g >= 0 ? '+' : ''}${g}%` : '—';
                          } else {
                            // compYear default
                            const v = row.monthlyAmounts2?.[m] || 0;
                            displayVal = v > 0 ? `₹${v.toLocaleString('en-IN')}` : '—';
                          }

                          return (
                            <td
                              key={m}
                              className={`py-2.5 px-3 text-right border-r border-white/5 ${
                                tableViewMode === 'monthlyGrowth'
                                  ? (displayVal === '—' ? 'text-gray-600' : isPositive ? 'text-emerald-400 font-bold' : 'text-rose-400 font-bold')
                                  : (displayVal === '—' ? 'text-gray-600 font-normal' : 'text-gray-200 font-semibold')
                              }`}
                            >
                              {displayVal}
                            </td>
                          );
                        })}

                        {/* Summary & Comparison Columns */}
                        <td className="py-2.5 px-3 text-right font-semibold text-gray-300 border-r border-white/10">
                          ₹{(row.total1 || 0).toLocaleString('en-IN')}
                        </td>
                        <td className="py-2.5 px-4 text-right font-extrabold text-gold bg-gold/[0.02] border-r border-white/10">
                          ₹{(row.total2 || 0).toLocaleString('en-IN')}
                        </td>
                        <td className={`py-2.5 px-3 text-right font-bold border-r border-white/10 ${
                          (row.diff || 0) >= 0 ? 'text-emerald-400' : 'text-rose-400'
                        }`}>
                          {(row.diff || 0) >= 0 ? '+' : ''}₹{(row.diff || 0).toLocaleString('en-IN')}
                        </td>
                        <td className="py-2.5 px-3 text-right border-r border-white/10">
                          <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-extrabold ${
                            (row.growth || 0) >= 0 ? 'bg-emerald-500/10 text-emerald-400' : 'bg-rose-500/10 text-rose-400'
                          }`}>
                            {(row.growth || 0) >= 0 ? '+' : ''}{row.growth || 0}%
                          </span>
                        </td>
                        <td className="py-2.5 px-4 text-right font-bold text-emerald-400 bg-emerald-500/[0.02]">
                          ₹{(row.avg2 || 0).toLocaleString('en-IN')}<span className="text-[9px] text-gray-500 block font-normal">/mo</span>
                        </td>
                      </tr>
                    ))}
                  </tbody>

                  {/* Grand Totals Footer */}
                  <tfoot>
                    <tr className="bg-[#0c1529] font-extrabold text-white border-t-2 border-white/20">
                      <td className="py-3 px-3 text-center text-gold sticky left-0 z-20 bg-[#0c1529] border-r border-white/10">
                        Σ
                      </td>
                      <td className="py-3 px-4 sticky left-12 z-20 bg-[#0c1529] border-r border-white/10 uppercase tracking-wider text-xs">
                        ANNUAL TOTALS ({filteredProRows.length} PROs)
                      </td>

                      {/* Month Total Cells */}
                      {tableViewMode !== 'summary' && months.map(m => {
                        if (tableViewMode === 'baseYear') {
                          const mTotal = filteredProRows.reduce((sum, r) => sum + (r.monthlyAmounts1?.[m] || 0), 0);
                          return (
                            <td key={m} className="py-3 px-3 text-right border-r border-white/5 text-gray-200 font-bold">
                              {mTotal > 0 ? `₹${mTotal.toLocaleString('en-IN')}` : '—'}
                            </td>
                          );
                        } else if (tableViewMode === 'monthlyGrowth') {
                          const m1 = filteredProRows.reduce((sum, r) => sum + (r.monthlyAmounts1?.[m] || 0), 0);
                          const m2 = filteredProRows.reduce((sum, r) => sum + (r.monthlyAmounts2?.[m] || 0), 0);
                          const g = m1 > 0 ? Math.round(((m2 - m1) / m1 * 100) * 10) / 10 : (m2 > 0 ? 100 : 0);
                          return (
                            <td key={m} className={`py-3 px-3 text-right border-r border-white/5 font-extrabold ${
                              g >= 0 ? 'text-emerald-400' : 'text-rose-400'
                            }`}>
                              {g >= 0 ? '+' : ''}{g}%
                            </td>
                          );
                        } else {
                          // compYear default
                          const mTotal = filteredProRows.reduce((sum, r) => sum + (r.monthlyAmounts2?.[m] || 0), 0);
                          return (
                            <td key={m} className="py-3 px-3 text-right border-r border-white/5 text-gray-200 font-bold">
                              {mTotal > 0 ? `₹${mTotal.toLocaleString('en-IN')}` : '—'}
                            </td>
                          );
                        }
                      })}

                      {/* Footer Totals */}
                      {(() => {
                        const sum1 = filteredProRows.reduce((sum, r) => sum + (r.total1 || 0), 0);
                        const sum2 = filteredProRows.reduce((sum, r) => sum + (r.total2 || 0), 0);
                        const diff = sum2 - sum1;
                        const growth = sum1 > 0 ? Math.round((diff / sum1 * 100) * 100) / 100 : 0;
                        return (
                          <>
                            <td className="py-3 px-3 text-right text-gray-200 font-bold border-r border-white/10">
                              ₹{sum1.toLocaleString('en-IN')}
                            </td>
                            <td className="py-3 px-4 text-right text-gold text-sm font-extrabold bg-gold/10 border-r border-white/10">
                              ₹{sum2.toLocaleString('en-IN')}
                            </td>
                            <td className={`py-3 px-3 text-right font-extrabold border-r border-white/10 ${
                              diff >= 0 ? 'text-emerald-400' : 'text-rose-400'
                            }`}>
                              {diff >= 0 ? '+' : ''}₹{diff.toLocaleString('en-IN')}
                            </td>
                            <td className="py-3 px-3 text-right border-r border-white/10">
                              <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-extrabold ${
                                growth >= 0 ? 'bg-emerald-500/20 text-emerald-400' : 'bg-rose-500/20 text-rose-400'
                              }`}>
                                {growth >= 0 ? '+' : ''}{growth}%
                              </span>
                            </td>
                            <td className="py-3 px-4 text-right text-emerald-400 text-sm font-extrabold bg-emerald-500/10">
                              ₹{Math.round(sum2 / 12).toLocaleString('en-IN')}
                              <span className="text-[9px] text-gray-400 block font-normal">/mo avg</span>
                            </td>
                          </>
                        );
                      })()}
                    </tr>
                  </tfoot>
                </table>
              )}
            </div>

            {/* Pagination Footer */}
            {filteredProRows.length > proPageSize && (
              <div className="flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-gray-400 pt-2">
                <span>
                  Showing {(proPage - 1) * proPageSize + 1} to {Math.min(proPage * proPageSize, filteredProRows.length)} of {filteredProRows.length} PROs
                </span>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => setProPage(p => Math.max(1, p - 1))}
                    disabled={proPage === 1}
                    className="p-1.5 bg-slate-900 border border-white/10 rounded-lg text-gray-300 hover:text-white disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <span className="px-3 py-1 font-bold text-white bg-slate-900 border border-white/10 rounded-lg">
                    Page {proPage} of {totalPages}
                  </span>
                  <button
                    onClick={() => setProPage(p => Math.min(totalPages, p + 1))}
                    disabled={proPage === totalPages}
                    className="p-1.5 bg-slate-900 border border-white/10 rounded-lg text-gray-300 hover:text-white disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="glass-card rounded-2xl p-12 text-center text-gray-400 text-sm">
          Please configure your Base Year and Comparison Year above to render differences.
        </div>
      )}
    </div>
  );
};

export default Comparison;
