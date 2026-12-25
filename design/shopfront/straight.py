import cv2, numpy as np
a=cv2.imread('photo.jpg')
W,H=1120,1450
M=cv2.getPerspectiveTransform(np.float32([[23,3],[1097,3],[1146,1442],[0,1442]]),np.float32([[0,0],[W,0],[W,H],[0,H]]))
b=cv2.warpPerspective(a,M,(W,H),flags=cv2.INTER_CUBIC); cv2.imwrite('straight.png',b)
s=b[:580].copy()
for x in range(0,W,100): cv2.line(s,(x,0),(x,580),(0,200,255),1); cv2.putText(s,str(x),(x+2,12),0,.4,(0,255,255),1)
for y in range(0,580,50): cv2.line(s,(0,y),(W,y),(0,200,255),1); cv2.putText(s,str(y),(2,y+12),0,.4,(0,255,255),1)
cv2.imwrite('grid.png',cv2.resize(s,None,fx=1.7,fy=1.7,interpolation=cv2.INTER_CUBIC))
