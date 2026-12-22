// Adds a tooltip to charts, for pointer, touch and arrow keys. Values come from the
// chart's own table, which is also what the Table view shows.
(function () {
  document.querySelectorAll('.chart').forEach(function (chart) {
    var type = chart.dataset.chart;
    var plot = chart.querySelector('.chart-plot');
    var columns = Array.from(chart.querySelectorAll('thead th'), function (th) { return th.textContent; });
    var rows = Array.from(chart.querySelectorAll('tbody tr'), function (tr) {
      return Array.from(tr.cells, function (cell) { return cell.textContent; });
    });
    var dots = Array.from(chart.querySelectorAll('.chart-dot'));
    var cursor = document.createElement('div');
    var tip = document.createElement('div');
    var active = -1;

    cursor.className = 'chart-cursor';
    tip.className = 'chart-tip';
    tip.setAttribute('role', 'status');
    cursor.hidden = tip.hidden = true;
    plot.prepend(cursor);
    plot.after(tip); // Outside the plot, whose role="img" would hide it from screen readers.
    plot.tabIndex = 0;

    function add(parent, tag, text) {
      var el = document.createElement(tag);
      if (text) el.textContent = text;
      parent.append(el);
      return el;
    }

    function show(index) {
      if (index === active) return;
      active = index;
      var none = index < 0;
      tip.hidden = none;
      cursor.hidden = none || type === 'scatter';
      dots.forEach(function (dot, i) {
        dot.classList.toggle('is-active', !none && (type === 'scatter' ? i : Number(dot.dataset.row)) === index);
      });
      if (none) return;

      var x = (index + 0.5) / rows.length;
      if (type === 'scatter') x = parseFloat(dots[index].style.left) / 100;
      if (type === 'bar') {
        cursor.style.left = index / rows.length * 100 + '%';
        cursor.style.width = 100 / rows.length + '%';
      } else {
        cursor.style.left = x * 100 + '%';
      }

      tip.textContent = '';
      add(tip, 'div', rows[index][0]);
      var list = add(tip, 'dl');
      columns.slice(1).forEach(function (name, i) {
        var value = add(list, 'dd');
        if (type !== 'scatter' && columns.length > 2) add(value, 'i').className = 'chart-s' + (i + 1);
        value.append(rows[index][i + 1]);
        add(list, 'dt', name);
      });

      // Beside the mark, on whichever side has more room, and never outside the chart.
      var gap = type === 'bar' ? plot.offsetWidth / rows.length / 2 + 6 : 14;
      var center = plot.offsetLeft + x * plot.offsetWidth;
      var left = x < 0.5 ? center + gap : center - gap - tip.offsetWidth;
      tip.style.left = Math.max(8, Math.min(left, chart.clientWidth - tip.offsetWidth - 8)) + 'px';
      tip.style.top = plot.offsetTop + 'px';
    }

    function find(event) {
      var box = plot.getBoundingClientRect();
      var x = event.clientX - box.left;
      var y = event.clientY - box.top;
      if (type !== 'scatter') return Math.max(0, Math.min(rows.length - 1, Math.floor(x / box.width * rows.length)));
      var best = -1;
      var nearest = 40; // Pixels: close enough to count as pointing at a dot.
      dots.forEach(function (dot, i) {
        var distance = Math.hypot(parseFloat(dot.style.left) / 100 * box.width - x, parseFloat(dot.style.top) / 100 * box.height - y);
        if (distance < nearest) { nearest = distance; best = i; }
      });
      return best;
    }

    plot.addEventListener('pointermove', function (e) { show(find(e)); });
    plot.addEventListener('pointerdown', function (e) { show(find(e)); });
    plot.addEventListener('pointerleave', function (e) { if (e.pointerType === 'mouse') show(-1); });
    document.addEventListener('pointerdown', function (e) { if (!plot.contains(e.target)) show(-1); });
    plot.addEventListener('focus', function () { if (active < 0 && plot.matches(':focus-visible')) show(0); });
    plot.addEventListener('blur', function () { show(-1); });
    plot.addEventListener('keydown', function (e) {
      var last = rows.length - 1;
      var next = { ArrowRight: Math.min(last, active + 1), ArrowLeft: Math.max(0, active - 1), Home: 0, End: last, Escape: -1 }[e.key];
      if (next === undefined) return;
      e.preventDefault();
      show(next);
    });
  });
})();
