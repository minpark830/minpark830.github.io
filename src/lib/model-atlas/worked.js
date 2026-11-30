/* Each calculation uses the same inputs and model functions as the plot. */
const decimal = (number, places = 3) => {
  if (number !== 0 && (Math.abs(number) >= 1e5 || Math.abs(number) < 10 ** (-places - 1))) {
    return Math.abs(number) < 1e-12 ? '≈0' : number.toExponential(2);
  }
  return Number(number.toFixed(places)).toString();
};
const percent = value => (100 * value).toFixed(2) + '%';
const worked = {
  regression(s) {
    const [x, y] = scatter.at(-1);
    const prediction = s.m * x + s.b, residual = y - prediction;
    const residuals = scatter.map(([input, target]) => target - (input * s.m + s.b));
    const sumSquares = residuals.reduce((a, r) => a + r * r, 0);
    const slopeGradient = -2 * mean(scatter.map(([input], i) => input * residuals[i]));
    return [
      ['Predict at the rightmost dot', 'At x = '+x+', the line gives ŷ ≈ '+decimal(s.m)+' × '+x+' + '+decimal(s.b)+' = '+decimal(prediction)+'. Its observed height is '+y+'.'],
      ['Measure the vertical gap', 'Residual ≈ '+y+' − ('+decimal(prediction)+') = '+decimal(residual)+'. Squaring this gap contributes '+decimal(residual**2)+' to the sum.'],
      ['Average all '+scatter.length+' errors', 'Sum of squared gaps ≈ '+decimal(sumSquares)+'. Dividing by '+scatter.length+' gives the displayed MSE of '+(sumSquares/scatter.length).toFixed(3)+'.'],
      ['Check the slope of the loss', '∂L/∂w ≈ '+decimal(slopeGradient,4)+' and ∂L/∂b ≈ '+decimal(-2*mean(residuals),4)+'. At the least-squares fit both are zero to numerical precision.']
    ];
  },
  classification(s) {
    const [x,y] = labels.find(([v])=>v===5.5);
    const score = x-s.center, p=sigmoid(score), boundary=s.center+Math.log(s.threshold/(1-s.threshold));
    const correct=labels.filter(([v,target])=>Number(sigmoid(v-s.center)>=s.threshold)===target).length;
    return [
      ['Score the positive example at x = 5.5', 'z = '+x+' − '+decimal(s.center)+' = '+decimal(score)+'. The sigmoid gives p = '+decimal(p,4)+'.'],
      ['Make the decision', 'At threshold '+decimal(s.threshold)+', the input boundary is '+decimal(boundary)+'. This example receives class '+Number(p>=s.threshold)+' and its observed label is '+y+'. The classifier gets '+correct+' of 12 labels right.'],
      ['Score its confidence', 'For this observed positive label, cross-entropy is −ln('+decimal(p,4)+') ≈ '+decimal(-Math.log(p))+' nats. Moving only the threshold leaves this loss fixed.']
    ];
  },
  descent(s) {
    const w=(s.path||[0]).at(-1), grad=2*(w-2), next=w-s.rate*grad, factor=1-2*s.rate;
    return [
      ['Differentiate at the current point', 'At w = '+decimal(w)+', L = '+decimal((w-2)**2)+' and dL/dw = 2(w − 2) ≈ '+decimal(grad)+'.'],
      ['Predict the next click', 'Next w ≈ '+decimal(w)+' − '+decimal(s.rate)+' × ('+decimal(grad)+') = '+decimal(next)+'. Its loss will be '+decimal((next-2)**2)+'.'],
      ['Read the convergence factor', 'Each update multiplies signed distance by '+decimal(factor)+' and loss by '+decimal(factor**2)+'. Compare that prediction with the next plotted point.']
    ];
  },
  generalization(s) {
    const [x,y]=testing[4];
    const nearest=[...training].sort((a,b)=>Math.abs(a[0]-x)-Math.abs(b[0]-x)).slice(0,s.k);
    const prediction=knn(x,s.k), err=prediction-y;
    return [
      ['Pick one held-out input', 'At x = '+decimal(x)+', the orange target is '+decimal(y)+'. The '+s.k+' nearest blue input'+(s.k===1?' is ':'s are ')+nearest.map(p=>decimal(p[0])).join(', ')+'.'],
      ['Average the observed outputs', 'The neighbor outputs are '+nearest.map(p=>decimal(p[1])).join(', ')+'. Their mean is '+decimal(prediction)+'.'],
      ['Measure the unseen error', 'This point contributes ('+decimal(prediction)+' − '+decimal(y)+')² ≈ '+decimal(err**2,4)+'. Averaging over all '+testing.length+' orange points gives '+decimal(mean(testing.map(([v,t])=>(knn(v,s.k)-t)**2)))+'.']
    ];
  },
  network(s) {
    const {x,y,u,v,out}=network(s), sum=x+y;
    return [
      ['Add the two inputs', 'x₁ + x₂ = '+x+' + '+y+' = '+sum+'. The pre-activation scores are '+sum+' and '+(sum-1)+'.'],
      ['Apply ReLU separately', 'h₁ = max(0, '+sum+') = '+u+'. The biased unit gives h₂ = max(0, '+(sum-1)+') = '+v+'.'],
      ['Combine the hidden values', 'ŷ = '+u+' + ('+decimal(s.weight)+') × '+v+' = '+decimal(out)+'. The XOR target for this pair is '+(x^y)+'.'],
      ['Predict sensitivity to the slider', 'For these inputs, ∂ŷ/∂w₂ = h₂ = '+v+'. Increasing the output weight by 0.1 would change the output by '+decimal(v*.1)+'.']
    ];
  },
  backprop(s) {
    const {h,y,L,g}=backward(s), eps=.0001;
    const check=(backward({w:s.w+eps}).L-backward({w:s.w-eps}).L)/(2*eps);
    const next=Math.max(-3,Math.min(3,s.w-.8*g));
    return [
      ['Run the forward pass', 'a = '+decimal(s.w)+' × 1.5 ≈ '+decimal(1.5*s.w)+', h ≈ '+decimal(h,4)+', ŷ ≈ '+decimal(y,4)+' and L ≈ '+decimal(L,5)+'.'],
      ['Multiply the local derivatives', 'From loss back to weight, the factors are '+decimal(2*(y-1),4)+' × 1.2 × '+decimal(h*(1-h),4)+' × 1.5. Their product is '+decimal(g,5)+'.'],
      ['Check with two nearby weights', 'Using ε = 0.0001 gives a central-difference gradient of '+decimal(check,5)+'. Compare it with the analytic product above.'],
      ['Apply one update', 'With step size 0.8 and the slider bounds, the next weight is '+decimal(next,5)+' and its loss is '+decimal(backward({w:next}).L,5)+'.']
    ];
  },
  tokens(s) {
    const word=['lower','wider','lowest'][s.word], tokens=tokenize(word,s.steps);
    const prev=tokenize(word,Math.max(0,s.steps-1));
    const rule=s.steps?vocabRules[s.steps-1]:null;
    return [
      ['Apply the selected rule',rule?'Rule '+s.steps+' looks for ['+rule.join(', ')+'] in ['+prev.join(', ')+']. It merges '+(prev.length-tokens.length)+' adjacent pair(s) on this word.':'At step zero the input is split into its '+word.length+' individual characters.'],
      ['Count the boundaries removed','After '+s.steps+' rules the sequence is ['+tokens.join(', ')+']. Across those rules '+(word.length-tokens.length)+' successful merges reduced '+word.length+' characters to '+tokens.length+' tokens.'],
      ['Connect tokens to the next layer','One embedding row is selected per token. For an illustrative width of 4, this word produces a '+tokens.length+' × 4 array before any context mixing.']
    ];
  },
  attention(s) {
    const i=s.query, q=Q[i].map(v=>v*s.scale), weights=attention(i,s.scale);
    const scores=K.slice(0,i+1).map(k=>(q[0]*k[0]+q[1]*k[1])/Math.sqrt(2));
    const j=weights.indexOf(Math.max(...weights)), k=K[j];
    return [
      ['Compute a query–key score','For “'+attWords[i]+'”, the scaled query is ['+q.map(v=>decimal(v)).join(', ')+']. Its score against “'+attWords[j]+'” is ('+decimal(q[0])+' × '+k[0]+' + '+decimal(q[1])+' × '+k[1]+') / √2 ≈ '+decimal(scores[j])+'.'],
      ['Normalize the visible scores','The scores ['+scores.map(v=>decimal(v)).join(', ')+'] give weights '+weights.map((w,n)=>attWords[n]+' '+percent(w)).join(', ')+'. Future positions have zero weight.'],
      ['Weight each value','The selected row gives '+weights.map((w,n)=>decimal(w)+' × ('+V[n]+')').join(' + ')+' ≈ '+decimal(weights.reduce((a,w,n)=>a+w*V[n],0))+'.']
    ];
  },
  language(s) {
    const record=predictions[s.prompt], p=record.prob[Math.round((s.temp-.5)*4)], base=record.prob[2];
    const label=i=>'“'+record.labels[i].trim()+'”';
    return [
      ['Compare two vocabulary entries', 'For this prefix, '+label(0)+' receives '+percent(p[0])+' and '+label(1)+' receives '+percent(p[1])+' at T = '+decimal(s.temp)+'. Their probability ratio is '+decimal(p[0]/p[1])+' to one.'],
      ['Recover the same logit gap', 'At T = 1 the log ratio is '+decimal(Math.log(base[0]/base[1]),4)+'. Divide that by '+decimal(s.temp)+' and exponentiate to recover the current ratio. The five visible tokens together account for '+percent(p.reduce((a,b)=>a+b,0))+' of the full distribution.'],
      ['Score a hypothetical target', 'Suppose the recorded next token had been '+label(0)+'. At the standard training temperature of 1, its loss would be −ln('+decimal(base[0],5)+') ≈ '+decimal(-Math.log(base[0]),4)+' nats. Under the selected temperature, the corresponding negative log probability is '+decimal(-Math.log(p[0]),4)+' nats.']
    ];
  }
};
function updateWorked(lesson, settings) {
  const list=document.getElementById('arithmetic');
  const rows=worked[lesson](settings).map(([title,body])=>{
    const item=document.createElement('li'), label=document.createElement('strong'), value=document.createElement('p');
    label.textContent=title;
    value.textContent=body;
    item.append(label,value);
    return item;
  });
  list.replaceChildren(...rows);
}
